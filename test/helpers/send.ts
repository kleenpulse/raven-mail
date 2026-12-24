import type { Delivered } from "@/lib/mail/deliver";
import type { ComposeDraft } from "@/lib/mail/types";
import type { MailSession } from "@/lib/session";
import { call, readJson, req } from "./request";

export type SendInput = { draft: Partial<ComposeDraft>; draftUid?: string; sendId?: string; resendOf?: string };
export type SendResult = { ok: true; data: Delivered } | { ok: false; error: string; code: string };

export async function postMail(session: MailSession | null, input: SendInput, opts: Parameters<typeof req>[1] = {}) {
	const { POST } = await import("@/app/api/mail/send/route");
	return call(POST, req("/api/mail/send", { json: { sendId: crypto.randomUUID(), ...input }, session, ...opts }));
}

export async function sendMail(session: MailSession, input: SendInput): Promise<SendResult> {
	return readJson<SendResult>(await postMail(session, input));
}
