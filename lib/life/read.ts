import "server-only";
import type { EnvelopeRow } from "@/lib/insights/types";
import { devGetMessage, isDevSession } from "@/lib/mail/dev-store";
import { withClient } from "@/lib/mail/imap";
import { decodeCharset, decodeTransfer, pickTextPart, type TextPartRef } from "@/lib/mail/mime";
import { sessionKey } from "@/lib/server/session-key";
import type { MailSession } from "@/lib/session";
import { factsFrom } from "./facts";
import { LIFE_LIMITS, type LifeFact } from "./types";

const CACHE_LIMIT = 2000;

const cache = new Map<string, LifeFact[]>();

function cacheKey(session: MailSession, row: EnvelopeRow): string {
	return `${sessionKey(session)}:${row.path}:${row.uid}:${row.messageId ?? row.date}`;
}

function remember(key: string, facts: LifeFact[]) {
	cache.delete(key);
	cache.set(key, facts);
	if (cache.size > CACHE_LIMIT) {
		const oldest = cache.keys().next().value;
		if (oldest !== undefined) cache.delete(oldest);
	}
}

export function forgetLifeFacts(): void {
	cache.clear();
}

function readDev(rows: readonly EnvelopeRow[]): Map<string, LifeFact[]> {
	const out = new Map<string, LifeFact[]>();
	for (const row of rows) {
		try {
			const message = devGetMessage(row.path, String(row.uid));
			out.set(row.id, factsFrom({ subject: row.subject, html: message.html || undefined, text: message.text }));
		} catch {
			continue;
		}
	}
	return out;
}

async function readImap(session: MailSession, rows: readonly EnvelopeRow[]): Promise<Map<string, LifeFact[]>> {
	const out = new Map<string, LifeFact[]>();
	const byPath = new Map<string, EnvelopeRow[]>();
	for (const row of rows) byPath.set(row.path, [...(byPath.get(row.path) ?? []), row]);

	await withClient(session, async (client) => {
		for (const [path, group] of byPath) {
			const lock = await client.getMailboxLock(path, { readOnly: true });
			try {
				const wanted = new Map(group.map((row) => [row.uid, row]));
				const shapes = await client.fetchAll(
					[...wanted.keys()],
					{ uid: true, envelope: true, bodyStructure: true },
					{ uid: true },
				);
				const parts = new Map<number, TextPartRef | null>();
				const byKey = new Map<string, number[]>();
				for (const msg of shapes) {
					const row = wanted.get(msg.uid);
					if (!row) continue;
					if (row.messageId && msg.envelope?.messageId !== row.messageId) continue;
					const part = pickTextPart(msg.bodyStructure, "text/html");
					parts.set(msg.uid, part);
					if (part) byKey.set(part.key, [...(byKey.get(part.key) ?? []), msg.uid]);
				}

				const bodies = new Map<number, string>();
				for (const [key, uids] of byKey) {
					const fetched = await client
						.fetchAll(
							uids,
							{ uid: true, bodyParts: [{ key, maxLength: LIFE_LIMITS.bodyBytes }] },
							{ uid: true, binary: true },
						)
						.catch(() => []);
					const mapKey = key.toLowerCase();
					for (const msg of fetched) {
						const part = parts.get(msg.uid);
						const raw = msg.bodyParts?.get(mapKey);
						if (!part || !raw) continue;
						const bytes = msg.binaryParts?.has(mapKey) ? raw : decodeTransfer(raw, part.encoding);
						bodies.set(msg.uid, decodeCharset(bytes, part.charset));
					}
				}

				for (const row of group) {
					if (!parts.has(row.uid)) continue;
					const part = parts.get(row.uid);
					if (!part) {
						out.set(row.id, []);
						continue;
					}
					const body = bodies.get(row.uid);
					if (body === undefined) continue;
					out.set(
						row.id,
						factsFrom(
							part.type === "text/html" ? { subject: row.subject, html: body } : { subject: row.subject, text: body },
						),
					);
				}
			} finally {
				lock.release();
			}
		}
	});
	return out;
}

export async function readLifeFacts(
	session: MailSession,
	rows: readonly EnvelopeRow[],
): Promise<Map<string, LifeFact[]>> {
	const out = new Map<string, LifeFact[]>();
	const missing: EnvelopeRow[] = [];
	for (const row of rows) {
		const hit = cache.get(cacheKey(session, row));
		if (hit) out.set(row.id, hit);
		else missing.push(row);
	}
	if (missing.length === 0) return out;
	const fresh = isDevSession(session) ? readDev(missing) : await readImap(session, missing);
	for (const row of missing) {
		const facts = fresh.get(row.id);
		if (!facts) continue;
		remember(cacheKey(session, row), facts);
		out.set(row.id, facts);
	}
	return out;
}
