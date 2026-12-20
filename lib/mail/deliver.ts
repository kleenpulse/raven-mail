import "server-only";
import { appendRaw, deleteMessages, findUidByMessageId, resolveSpecial, setFlags } from "@/lib/mail/imap";
import { buildRawMessage, sendRaw, serverSavesSentCopy } from "@/lib/mail/smtp";
import { invalidateSnapshot } from "@/lib/mail/snapshot";
import { resolveSpecialFolder } from "@/lib/mail/folders";
import {
	devAllMessages,
	devDeleteMessages,
	devListFolders,
	devSaveDraft,
	devSendMessage,
	devSetFlags,
	isDevSession,
} from "@/lib/mail/dev-store";
import type { Draft } from "@/lib/mail/draft-schema";
import type { MailSession } from "@/lib/session";
import { createFollowUp } from "@/lib/follow-ups/service";
import { dueAtFor, recipientLine } from "@/lib/follow-ups/when";
import type { SendReminder } from "@/lib/follow-ups/types";
import { IntegrationError } from "@/lib/integrations/errors";
import { throwIfCancelled } from "@/lib/mail/send-cancel";

export type Delivered = { messageId: string; reminder?: SendReminder };

export type DeliverOptions = {
	draftUid?: string;
	messageId?: string;
	onAccepted?: (messageId: string) => Promise<void>;
	signal?: AbortSignal;
};

export const devFrom = (session: MailSession) => ({
	address: session.email,
	name: session.displayName || undefined,
});

function answersTo(draft: Draft): string | undefined {
	return draft.inReplyTo && /^<[^<>\s]+>$/.test(draft.inReplyTo) ? draft.inReplyTo : undefined;
}

async function markAnswered(session: MailSession, draft: Draft): Promise<void> {
	if (draft.source) {
		await setFlags(session, draft.source.folder, [draft.source.uid], { add: ["\\Answered"] });
		return;
	}
	const messageId = answersTo(draft);
	if (!messageId) return;
	const uid = await findUidByMessageId(session, "INBOX", messageId);
	if (uid) await setFlags(session, "INBOX", [uid], { add: ["\\Answered"] });
}

export async function removeDraftCopy(session: MailSession, draftUid: string): Promise<void> {
	if (isDevSession(session)) {
		const drafts = resolveSpecialFolder(devListFolders(), "\\Drafts");
		if (drafts) devDeleteMessages(drafts, [draftUid], null);
		return;
	}
	const drafts = await resolveSpecial(session, "\\Drafts");
	if (drafts) await deleteMessages(session, drafts, [draftUid], null);
}

export async function saveDraftCopy(session: MailSession, draft: Draft, replaces?: string): Promise<{ uid?: string } | null> {
	if (isDevSession(session)) return devSaveDraft(draft, devFrom(session), replaces);
	const draftsFolder = await resolveSpecial(session, "\\Drafts");
	if (!draftsFolder) return null;
	const { raw, messageId } = await buildRawMessage(session, draft, { keepBcc: true });
	const appended = await appendRaw(session, draftsFolder, raw, ["\\Draft", "\\Seen"]);
	const uid =
		appended.uid ?? (await findUidByMessageId(session, draftsFolder, messageId).catch(() => null)) ?? undefined;
	if (replaces && replaces !== uid) await deleteMessages(session, draftsFolder, [replaces], null).catch(() => {});
	return { uid };
}

export async function saveSentCopy(session: MailSession, raw: Buffer): Promise<void> {
	if (serverSavesSentCopy(session)) return;
	const sent = await resolveSpecial(session, "\\Sent");
	if (sent) await appendRaw(session, sent, raw, ["\\Seen"]);
}

async function remindAfterSend(session: MailSession, draft: Draft, messageId: string): Promise<SendReminder | undefined> {
	if (!draft.remind || !messageId) return undefined;
	const dueAt = dueAtFor(draft.remind);
	if (!dueAt) return { ok: false, error: "The reminder time had passed, so no reminder was set." };
	try {
		const sent = isDevSession(session) ? "Sent" : ((await resolveSpecial(session, "\\Sent")) ?? "Sent");
		const target = { messageId, subject: draft.subject, to: recipientLine(draft.to), folder: sent, uid: "" };
		return { ok: true, dueAt: (await createFollowUp(session, target, dueAt)).dueAt };
	} catch (err) {
		if (err instanceof IntegrationError) return { ok: false, error: err.message, hint: err.hint };
		return { ok: false, error: "Sent, but the reminder couldn't be saved." };
	}
}

export async function deliver(session: MailSession, draft: Draft, options: DeliverOptions = {}): Promise<Delivered> {
	throwIfCancelled(options.signal);
	if (isDevSession(session)) {
		const { messageId } = devSendMessage(draft, devFrom(session), options.messageId);
		await options.onAccepted?.(messageId);
		const answers = answersTo(draft);
		const original =
			draft.source ?? (answers && devAllMessages().find((m) => m.folder === "INBOX" && m.messageId === answers));
		if (original) devSetFlags(original.folder, [original.uid], { answered: true });
		if (options.draftUid) await removeDraftCopy(session, options.draftUid);
		return { messageId, reminder: await remindAfterSend(session, draft, messageId) };
	}

	const { raw, envelope } = await buildRawMessage(session, draft, { messageId: options.messageId });
	const messageId = await sendRaw(session, raw, envelope, options.signal);
	await options.onAccepted?.(messageId);

	await Promise.allSettled([
		saveSentCopy(session, raw),
		markAnswered(session, draft),
		options.draftUid ? removeDraftCopy(session, options.draftUid) : Promise.resolve(),
	]);
	invalidateSnapshot(session);

	return { messageId, reminder: await remindAfterSend(session, draft, messageId) };
}
