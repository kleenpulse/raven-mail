import { z } from "zod";
import { androidNotice } from "@/lib/android/notice";
import { mailError, uidParam } from "@/lib/api/mail-read";
import { blockMatcher } from "@/lib/blocks/match";
import { getBlocks } from "@/lib/blocks/service";
import { dbConfigured } from "@/lib/db";
import { integrationRoute, limiter } from "@/lib/integrations/route";
import { detectArrivals } from "@/lib/mail/arrivals";
import { devListMessages, isDevSession } from "@/lib/mail/dev-store";
import { ARRIVALS_LIMIT, listArrivals } from "@/lib/mail/imap";
import { HOME_TABS, ofKinds, type HomeTab } from "@/lib/mail/split-inbox";
import type { MailSummary } from "@/lib/mail/types";
import { json, parseWith, requireApiSession } from "@/lib/server/guard";
import { sessionKey } from "@/lib/server/session-key";
import type { MailSession } from "@/lib/session";

export const maxDuration = 60;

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

function newMail(session: MailSession, since: number | null, kinds: readonly HomeTab[]) {
	if (isDevSession(session)) return detectArrivals(since, devListMessages("INBOX", { limit: ARRIVALS_LIMIT }).messages);
	const sorted = kinds.length > 0 && HOME_TABS.some((kind) => !kinds.includes(kind));
	return listArrivals(session, since, { previews: sorted }).catch(mailError);
}

export const GET = integrationRoute(async (request) => {
	const session = await requireApiSession();
	checks(session);
	const { since, named, kinds = HOME_TABS } = parseWith(querySchema, Object.fromEntries(new URL(request.url).searchParams));
	const next = await newMail(session, since === undefined ? null : Number(since), kinds);
	const wanted = ofKinds(await notBlocked(session, next.arrivals), kinds, NO_DEEP);
	const items = wanted.map((message) => ({ uid: message.uid, from: message.from.name || message.from.address, subject: message.subject }));
	return json({
		ok: true,
		data: {
			watermark: next.watermark === null ? null : String(next.watermark),
			notice: androidNotice(items, { account: sessionKey(session), label: session.email }, named === "1"),
		},
	});
});
