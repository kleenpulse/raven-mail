import "server-only";
import { randomUUID } from "node:crypto";
import { openRow, sealRow } from "@/lib/db/sealed";
import { tenantKey } from "@/lib/integrations/crypto";
import { IntegrationError } from "@/lib/integrations/errors";
import { recipientLine } from "@/lib/follow-ups/when";
import type { SendReminder } from "@/lib/follow-ups/types";
import { deliver, removeDraftCopy, saveDraftCopy, saveSentCopy } from "@/lib/mail/deliver";
import { devAllMessages, isDevSession } from "@/lib/mail/dev-store";
import type { Draft } from "@/lib/mail/draft-schema";
import { findUidByMessageId, resolveSpecial } from "@/lib/mail/imap";
import { buildRawMessage, messageIdFor, serverSavesSentCopy, verifySmtp } from "@/lib/mail/smtp";
import type { MailSession } from "@/lib/session";
import { connectFailure, failureOf } from "./outcome";
import {
	countScheduled,
	dropScheduled,
	insertScheduled,
	listScheduled,
	moveScheduled,
	readScheduled,
	type ScheduledMeta,
} from "./repo";
import {
	SCHEDULED_LIMIT,
	SCHEDULED_STATUSES,
	type ScheduledList,
	type ScheduledMode,
	type ScheduledStatus,
	type ScheduledSummary,
	type ScheduledView,
	type SendOutcome,
	type SentScheduled,
} from "./types";
import { claimIsStale, dueNow, lateBy, RUN_LIMIT, stateOf } from "./when";

const OPEN: readonly ScheduledStatus[] = ["waiting", "held"];
const UNREADABLE: ScheduledSummary = { messageId: "", subject: "", to: "", files: 0, mode: "new" };

const bodyId = (id: string) => `${id}:body`;

function gone(): IntegrationError {
	return new IntegrationError("not_found", {
		message: "That scheduled message is gone, or it is being sent now.",
		hint: "Look in Sent and in Drafts.",
	});
}

function summaryOf(row: Pick<ScheduledMeta, "id" | "sealed">, key: string): ScheduledSummary | null {
	try {
		return openRow<ScheduledSummary>("scheduled", row.sealed, key, row.id);
	} catch {
		return null;
	}
}

function toView(row: ScheduledMeta, key: string, now: Date): ScheduledView {
	const summary = summaryOf(row, key);
	return {
		...(summary ?? UNREADABLE),
		id: row.id,
		dueAt: row.dueAt.toISOString(),
		state: summary ? stateOf(row, now) : "unreadable",
		problem: row.problem,
		createdAt: row.createdAt.toISOString(),
	};
}

async function inSent(session: MailSession, messageId: string): Promise<boolean> {
	if (isDevSession(session)) return devAllMessages().some((m) => m.folder === "Sent" && m.messageId === messageId);
	const sent = await resolveSpecial(session, "\\Sent");
	return Boolean(sent && (await findUidByMessageId(session, sent, messageId)));
}

export async function listScheduledSends(session: MailSession): Promise<ScheduledList> {
	const key = tenantKey(session);
	const now = new Date();
	return { items: (await listScheduled(key)).map((row) => toView(row, key, now)), sent: [] };
}

export async function scheduleSend(
	session: MailSession,
	input: { id: string; draft: Draft; mode: ScheduledMode; draftUid?: string },
	dueAt: Date,
): Promise<ScheduledView> {
	const key = tenantKey(session);
	const { id } = input;
	const already = await readScheduled(key, id);
	if (already) return toView(already, key, new Date());
	if ((await countScheduled(key)) >= SCHEDULED_LIMIT) {
		throw new IntegrationError("limit_reached", {
			message: `You have ${SCHEDULED_LIMIT} scheduled messages.`,
			hint: "Send or cancel some first.",
		});
	}
	const summary: ScheduledSummary = {
		messageId: messageIdFor(session.email, randomUUID()),
		subject: input.draft.subject,
		to: recipientLine(input.draft.to),
		files: (input.draft.attachments ?? []).filter((file) => !file.cid).length,
		mode: input.mode,
	};
	const added = await insertScheduled({
		id,
		accountKey: key,
		sealed: sealRow("scheduled", summary, key, id),
		body: sealRow("scheduled", input.draft, key, bodyId(id)),
		dueAt,
	});
	const row = added ?? (await readScheduled(key, id));
	if (!row) throw gone();
	if (input.draftUid) await removeDraftCopy(session, input.draftUid).catch(() => {});
	return toView(row, key, new Date());
}

async function finishSent(session: MailSession, key: string, row: ScheduledMeta, summary: ScheduledSummary | null): Promise<void> {
	if (summary && !isDevSession(session) && !serverSavesSentCopy(session) && !(await inSent(session, summary.messageId))) {
		const full = await readScheduled(key, row.id);
		if (full) {
			const draft = openRow<Draft>("scheduled", full.body, key, bodyId(row.id));
			const { raw } = await buildRawMessage(session, draft, { messageId: summary.messageId, date: row.sentAt ?? undefined });
			await saveSentCopy(session, raw);
		}
	}
	await dropScheduled(key, row.id, ["sent"]);
}

async function settle(session: MailSession, key: string, row: ScheduledMeta, now: Date): Promise<SentScheduled | null> {
	const summary = summaryOf(row, key);
	const sent: SentScheduled = { subject: summary?.subject ?? "", to: summary?.to ?? "", lateMs: 0 };
	if (row.status === "sent") {
		if (!claimIsStale(row.sentAt, now)) return null;
		await finishSent(session, key, row, summary);
		return sent;
	}
	if (row.status !== "sending" || !claimIsStale(row.claimedAt, now)) return null;
	if (summary && (await inSent(session, summary.messageId))) {
		await dropScheduled(key, row.id, ["sending"]);
		return sent;
	}
	await moveScheduled(key, row.id, ["sending"], { status: "held", problem: "unsure" });
	return null;
}

async function sendOne(
	session: MailSession,
	key: string,
	id: string,
	from: readonly ScheduledStatus[],
	now: Date,
	dueBy?: Date,
): Promise<SendOutcome> {
	if (!isDevSession(session)) {
		try {
			await verifySmtp(session);
		} catch (err) {
			const problem = connectFailure(err);
			await moveScheduled(key, id, ["waiting"], problem === "sign-in" ? { status: "held", problem } : { problem });
			return { kind: "kept", problem };
		}
	}

	const claimed = await moveScheduled(key, id, from, { status: "sending", claimedAt: new Date(), problem: null }, dueBy);
	if (!claimed) return { kind: "skipped" };

	let summary: ScheduledSummary;
	let draft: Draft;
	try {
		const full = await readScheduled(key, id);
		if (!full) return { kind: "skipped" };
		summary = openRow<ScheduledSummary>("scheduled", full.sealed, key, id);
		draft = openRow<Draft>("scheduled", full.body, key, bodyId(id));
	} catch {
		await moveScheduled(key, id, ["sending"], { status: "held", problem: "refused" });
		return { kind: "kept", problem: "refused" };
	}

	const sent = (reminder?: SendReminder): SendOutcome => ({
		kind: "sent",
		sent: { subject: summary.subject, to: summary.to, lateMs: lateBy(claimed.dueAt, now), ...(reminder ? { reminder } : {}) },
	});
	let accepted = false;
	try {
		const { reminder } = await deliver(session, draft, {
			messageId: summary.messageId,
			onAccepted: async () => {
				accepted = true;
				await moveScheduled(key, id, SCHEDULED_STATUSES, { status: "sent", sentAt: new Date() }).catch(() => null);
			},
		});
		await dropScheduled(key, id, SCHEDULED_STATUSES).catch(() => false);
		return sent(reminder);
	} catch (err) {
		if (accepted) return sent();
		const failure = failureOf(err);
		if (failure === "retry") {
			await moveScheduled(key, id, ["sending"], { status: "waiting", problem: "offline", claimedAt: null });
			return { kind: "kept", problem: "offline" };
		}
		await moveScheduled(key, id, ["sending"], { status: "held", problem: failure });
		return { kind: "kept", problem: failure };
	}
}

export async function runScheduled(session: MailSession): Promise<ScheduledList> {
	const key = tenantKey(session);
	const now = new Date();
	const sent: SentScheduled[] = [];
	let budget = RUN_LIMIT;
	for (const row of await listScheduled(key)) {
		if (row.status === "sending" || row.status === "sent") {
			const settled = await settle(session, key, row, now).catch(() => null);
			if (settled) sent.push(settled);
		} else if (budget > 0 && dueNow(row, now)) {
			budget -= 1;
			const outcome = await sendOne(session, key, row.id, ["waiting"], now, now);
			if (outcome.kind === "sent") sent.push(outcome.sent);
		}
	}
	const after = new Date();
	return { items: (await listScheduled(key)).map((row) => toView(row, key, after)), sent };
}

export async function sendScheduledNow(session: MailSession, id: string): Promise<SendOutcome> {
	const outcome = await sendOne(session, tenantKey(session), id, OPEN, new Date());
	if (outcome.kind === "skipped") throw gone();
	return outcome;
}

export async function rescheduleSend(session: MailSession, id: string, dueAt: Date): Promise<ScheduledView> {
	const key = tenantKey(session);
	const row = await moveScheduled(key, id, OPEN, { dueAt, status: "waiting", problem: null });
	if (!row) throw gone();
	return toView(row, key, new Date());
}

export async function scheduledToDrafts(session: MailSession, id: string): Promise<{ draftUid?: string }> {
	const key = tenantKey(session);
	const full = await readScheduled(key, id);
	if (!full || !OPEN.includes(full.status)) throw gone();
	let draft: Draft;
	try {
		draft = openRow<Draft>("scheduled", full.body, key, bodyId(id));
	} catch {
		throw new IntegrationError("invalid_request", {
			message: "Raven can't read this message any more.",
			hint: "You can only delete it.",
		});
	}
	const saved = await saveDraftCopy(session, { ...draft, subject: draft.subject || "(no subject)" });
	if (!saved) {
		throw new IntegrationError("folder_missing", {
			message: "No Drafts folder found on this account.",
			hint: "The message is still scheduled.",
		});
	}
	if (!(await dropScheduled(key, id, OPEN))) {
		if (saved.uid) await removeDraftCopy(session, saved.uid).catch(() => {});
		throw gone();
	}
	return { draftUid: saved.uid };
}

export async function removeScheduled(session: MailSession, id: string): Promise<void> {
	if (!(await dropScheduled(tenantKey(session), id, OPEN))) throw gone();
}
