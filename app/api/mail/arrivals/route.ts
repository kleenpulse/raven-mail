import { z } from "zod";
import { androidNotice } from "@/lib/android/notice";
import { mailError, uidParam } from "@/lib/api/mail-read";
import { blockMatcher } from "@/lib/blocks/match";
import { getBlocks } from "@/lib/blocks/service";
import { dbConfigured } from "@/lib/db";
import { integrationRoute, limiter } from "@/lib/integrations/route";
import { detectArrivals } from "@/lib/mail/arrivals";
import { devListMessages, isDevSession } from "@/lib/mail/dev-store";
import { listMessages } from "@/lib/mail/imap";
import { HOME_TABS, ofKinds } from "@/lib/mail/split-inbox";
import type { MailSummary } from "@/lib/mail/types";
import { json, parseWith, requireApiSession } from "@/lib/server/guard";
import { sessionKey } from "@/lib/server/session-key";
import type { MailSession } from "@/lib/session";

export const maxDuration = 60;

const WATCH_LIMIT = 10;
const NO_DEEP = new Map<string, never>();

const querySchema = z.object({
	since: uidParam.optional(),
	named: z.enum(["0", "1"]).optional(),
	kinds: z
		.string()
		.max(200)
		.transform((value) => value.split(",").filter(Boolean))
		.pipe(z.array(z.enum(HOME_TABS)))
		.optional(),
});

const checks = limiter(12);

async function notBlocked(session: MailSession, arrivals: MailSummary[]): Promise<MailSummary[]> {
	if (arrivals.length === 0 || !dbConfigured()) return arrivals;
	const blocked = blockMatcher(await getBlocks(session));
	return arrivals.filter((message) => !blocked(message.from.address));
}

export const GET = integrationRoute(async (request) => {
	const session = await requireApiSession();
	checks(session);
	const { since, named, kinds } = parseWith(querySchema, Object.fromEntries(new URL(request.url).searchParams));
	const { messages } = isDevSession(session)
		? devListMessages("INBOX", { limit: WATCH_LIMIT })
		: await listMessages(session, "INBOX", { limit: WATCH_LIMIT }).catch(mailError);
	const next = detectArrivals(since === undefined ? null : Number(since), messages);
	const wanted = ofKinds(await notBlocked(session, next.arrivals), kinds ?? HOME_TABS, NO_DEEP);
	const items = wanted.map((message) => ({ uid: message.uid, from: message.from.name || message.from.address, subject: message.subject }));
	return json({
		ok: true,
		data: {
			watermark: next.watermark === null ? null : String(next.watermark),
			notice: androidNotice(items, { account: sessionKey(session), label: session.email }, named === "1"),
		},
	});
});
