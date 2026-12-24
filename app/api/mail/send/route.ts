import { after } from "next/server";
import { z } from "zod";
import { deliver, type Delivered } from "@/lib/mail/deliver";
import { draftSchema, draftUidSchema } from "@/lib/mail/draft-schema";
import { SendCancelledError, trackSend } from "@/lib/mail/send-cancel";
import { SEND_LIMITS } from "@/lib/mail/send-limits";
import { sendOnce } from "@/lib/mail/send-once";
import { messageIdFor, SendUnsureError } from "@/lib/mail/smtp";
import { readJson, requireApiSession, route } from "@/lib/server/guard";
import { sessionKey } from "@/lib/server/session-key";
import type { MailSession } from "@/lib/session";

export const maxDuration = 300;

const LIMIT = (process.env.VERCEL ? SEND_LIMITS.vercel : SEND_LIMITS.selfHosted).body;

const sendIdSchema = z.uuid("Invalid send id.");
const bodySchema = z.object({
	draft: draftSchema.refine((draft) => draft.to.trim(), "Add at least one recipient."),
	draftUid: draftUidSchema,
	sendId: sendIdSchema,
	resendOf: sendIdSchema.optional(),
});

type Answer = { ok: true; data: Delivered } | { ok: false; error: string; code: "cancelled" | "unsure" | "not_sent" };

async function send(session: MailSession, mail: z.infer<typeof bodySchema>): Promise<Answer> {
	const tracked = trackSend(sessionKey(session), mail.sendId);
	const messageId = messageIdFor(session.email, mail.resendOf ?? mail.sendId);
	let accepted = false;
	const onAccepted = async () => void (accepted = true);
	try {
		const data = await deliver(session, mail.draft, { draftUid: mail.draftUid, messageId, onAccepted, signal: tracked.signal });
		return { ok: true, data };
	} catch (err) {
		if (accepted) return { ok: true, data: { messageId } };
		const error = err instanceof Error ? err.message : "Request failed.";
		if (err instanceof SendCancelledError) return { ok: false, error, code: "cancelled" };
		if (err instanceof SendUnsureError) return { ok: false, error, code: "unsure" };
		return { ok: false, error, code: "not_sent" };
	} finally {
		tracked.done();
	}
}

function answerEarly(answer: Promise<Answer>): Response {
	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			controller.enqueue(encoder.encode(" "));
			controller.enqueue(encoder.encode(JSON.stringify(await answer)));
			controller.close();
		},
	});
	const headers = {
		"Content-Type": "application/json",
		"Cache-Control": "private, no-store, no-transform",
		"X-Accel-Buffering": "no",
	};
	return new Response(stream, { headers });
}

export const POST = route(async (request) => {
	const session = await requireApiSession(request);
	const mail = await readJson(request, bodySchema, { maxBytes: LIMIT });
	const answer = sendOnce(sessionKey(session), mail.sendId, () => send(session, mail));
	after(() => answer);
	return answerEarly(answer);
});
