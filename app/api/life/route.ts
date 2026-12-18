import { z } from "zod";
import { mailError } from "@/lib/api/mail-read";
import { isValidTimeZone } from "@/lib/insights/bins";
import { lifeCandidates } from "@/lib/life/candidates";
import { currentCards, lifeMail, mergeCards, toCards } from "@/lib/life/cards";
import { readLifeFacts } from "@/lib/life/read";
import type { LifeResponse } from "@/lib/life/types";
import { getSnapshot } from "@/lib/mail/snapshot";
import { HttpError, json, parseWith, requireApiSession, route } from "@/lib/server/guard";

export const maxDuration = 60;

const querySchema = z.object({ tz: z.string().max(64).default("UTC") });

export const GET = route(async (request) => {
	const session = await requireApiSession();
	const { tz } = parseWith(querySchema, Object.fromEntries(new URL(request.url).searchParams));
	if (!isValidTimeZone(tz)) throw new HttpError(400, "Unknown time zone.", "bad_request");
	const snapshot = await getSnapshot(session, { days: 30 }).catch(mailError);
	const { rows, skipped } = lifeCandidates(snapshot.rows, { self: [session.email] });
	const facts = await readLifeFacts(session, rows).catch(mailError);
	const cards = rows.flatMap((row) => toCards(lifeMail(row), facts.get(row.id) ?? []));
	const data: LifeResponse = { cards: currentCards(mergeCards(cards), Date.now(), tz), read: facts.size, skipped };
	return json({ ok: true, data });
});
