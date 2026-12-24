"use server";

import { z } from "zod";
import { requireSession } from "@/lib/server/guard";
import {
  deleteMessages,
  expandThreadUids,
  moveMessages,
  resolveSpecial,
  setFlags,
} from "@/lib/mail/imap";
import { invalidateSnapshot } from "@/lib/mail/snapshot";
import { resolveSpecialFolder } from "@/lib/mail/folders";
import {
  devDeleteMessages,
  devExpandThread,
  devListFolders,
  devMoveMessages,
  devSetFlags,
  isDevSession,
} from "@/lib/mail/dev-store";
import type { MailSession } from "@/lib/session";
import type { ActionResult, ComposeDraft } from "@/lib/mail/types";
import type { SendReminder } from "@/lib/follow-ups/types";
import { deliver, removeDraftCopy, saveDraftCopy } from "@/lib/mail/deliver";
import { draftSchema, draftUidSchema, folderSchema, uidSchema } from "@/lib/mail/draft-schema";
import { SendCancelledError, trackSend } from "@/lib/mail/send-cancel";
import { sessionKey } from "@/lib/server/session-key";

const sendIdSchema = z.uuid("Invalid send id.").optional();

// Reads live in app/api/mail/* (GET route handlers); these are mutations only.

// Unvalidated uids were joined straight into an IMAP sequence set — "1:*" hit a whole folder.
const uidsSchema = z.array(uidSchema).min(1).max(500);
// Server thread ids (Gmail X-GM-THRID digits, RFC 8474 THREADID tokens): act on the whole thread.
const threadIdsSchema = z
  .array(z.string().regex(/^[\w.:-]{1,64}$/, "Invalid thread id."))
  .max(50)
  .optional();

const setFlagsSchema = z.object({
  folder: folderSchema,
  uids: uidsSchema,
  seen: z.boolean().optional(),
  flagged: z.boolean().optional(),
  threadIds: threadIdsSchema,
});
const moveSchema = z.object({
  folder: folderSchema,
  uids: uidsSchema,
  destination: folderSchema,
  threadIds: threadIdsSchema,
});
const deleteSchema = z.object({ folder: folderSchema, uids: uidsSchema, threadIds: threadIdsSchema });

/** The uids plus every other message of those server threads in the folder, loaded or not. */
async function wholeThreads(
  session: MailSession,
  folder: string,
  uids: string[],
  threadIds: string[] = [],
): Promise<string[]> {
  if (threadIds.length === 0) return uids;
  return isDevSession(session)
    ? devExpandThread(folder, uids, threadIds)
    : expandThreadUids(session, folder, uids, threadIds);
}

function fail(err: unknown): ActionResult<never> {
  const message = err instanceof Error ? err.message : "Request failed.";
  return { ok: false, error: message };
}

function invalid(error: z.ZodError): ActionResult<never> {
  return { ok: false, error: error.issues[0]?.message ?? "Invalid request." };
}

// requireSession() stays outside try: redirect() works by throwing and must not be swallowed.

export async function setFlagsAction(account: string, input: z.input<typeof setFlagsSchema>): Promise<ActionResult> {
  const session = await requireSession(account);
  const parsed = setFlagsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { folder, seen, flagged, threadIds } = parsed.data;
  try {
    const uids = await wholeThreads(session, folder, parsed.data.uids, threadIds);
    if (isDevSession(session)) {
      devSetFlags(folder, uids, { seen, flagged });
      return { ok: true, data: null };
    }
    const add: string[] = [];
    const remove: string[] = [];
    if (seen === true) add.push("\\Seen");
    if (seen === false) remove.push("\\Seen");
    if (flagged === true) add.push("\\Flagged");
    if (flagged === false) remove.push("\\Flagged");
    await setFlags(session, folder, uids, { add, remove });
    return { ok: true, data: null };
  } catch (err) {
    return fail(err);
  } finally {
    invalidateSnapshot(session);
  }
}

export async function moveMessagesAction(account: string, input: z.input<typeof moveSchema>): Promise<ActionResult> {
  const session = await requireSession(account);
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { folder, destination, threadIds } = parsed.data;
  try {
    const uids = await wholeThreads(session, folder, parsed.data.uids, threadIds);
    if (isDevSession(session)) {
      devMoveMessages(folder, uids, destination);
      return { ok: true, data: null };
    }
    // Junk → Inbox is "Not spam": the provider's filter should hear it too.
    const [junk, inbox] = await Promise.all([resolveSpecial(session, "\\Junk"), resolveSpecial(session, "\\Inbox")]);
    const notJunk = Boolean(junk) && folder === junk && destination === inbox;
    await moveMessages(session, folder, uids, destination, { notJunk });
    return { ok: true, data: null };
  } catch (err) {
    return fail(err);
  } finally {
    invalidateSnapshot(session);
  }
}

export async function deleteMessagesAction(account: string, input: z.input<typeof deleteSchema>): Promise<ActionResult> {
  const session = await requireSession(account);
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { folder, threadIds } = parsed.data;
  try {
    const uids = await wholeThreads(session, folder, parsed.data.uids, threadIds);
    if (isDevSession(session)) {
      devDeleteMessages(folder, uids, resolveSpecialFolder(devListFolders(), "\\Trash"));
      return { ok: true, data: null };
    }
    await deleteMessages(session, folder, uids, await resolveSpecial(session, "\\Trash"));
    return { ok: true, data: null };
  } catch (err) {
    return fail(err);
  } finally {
    invalidateSnapshot(session);
  }
}

export type SendResult =
  | ActionResult<{ messageId: string; reminder?: SendReminder }>
  | { ok: false; error: string; cancelled: true };

export async function sendMessageAction(account: string, input: {
  draft: ComposeDraft;
  /** The saved draft this message came from; its server copy goes once sent. */
  draftUid?: string;
  sendId?: string;
}): Promise<SendResult> {
  const session = await requireSession(account);
  const parsed = draftSchema.safeParse(input.draft);
  if (!parsed.success) return invalid(parsed.error);
  const fromDraft = draftUidSchema.safeParse(input.draftUid);
  if (!fromDraft.success) return invalid(fromDraft.error);
  const sendId = sendIdSchema.safeParse(input.sendId);
  if (!sendId.success) return invalid(sendId.error);
  const draft = parsed.data;
  if (!draft.to.trim()) {
    return { ok: false, error: "Add at least one recipient." };
  }

  const tracked = sendId.data ? trackSend(sessionKey(session), sendId.data) : null;
  try {
    return { ok: true, data: await deliver(session, draft, { draftUid: fromDraft.data, signal: tracked?.signal }) };
  } catch (err) {
    if (err instanceof SendCancelledError) return { ok: false, error: err.message, cancelled: true };
    return fail(err);
  } finally {
    tracked?.done();
  }
}

/**
 * Saves a new server copy, then deletes the one it replaces (`draftUid`). In
 * that order, a failure part way leaves an extra copy, never no copy.
 */
export async function saveDraftAction(account: string, input: {
  draft: ComposeDraft;
  draftUid?: string;
}): Promise<ActionResult<{ uid?: string }>> {
  const session = await requireSession(account);
  const parsed = draftSchema.safeParse(input.draft);
  if (!parsed.success) return invalid(parsed.error);
  const previous = draftUidSchema.safeParse(input.draftUid);
  if (!previous.success) return invalid(previous.error);
  const draft = { ...parsed.data, subject: parsed.data.subject || "(no subject)" };
  const replaces = previous.data;

  try {
    const saved = await saveDraftCopy(session, draft, replaces);
    if (!saved) return { ok: false, error: "No Drafts folder found on this account." };
    return { ok: true, data: { uid: saved.uid } };
  } catch (err) {
    return fail(err);
  }
}

export async function discardDraftAction(account: string, input: { draftUid: string }): Promise<ActionResult> {
  const session = await requireSession(account);
  const parsed = uidSchema.safeParse(input.draftUid);
  if (!parsed.success) return invalid(parsed.error);
  try {
    await removeDraftCopy(session, parsed.data);
    return { ok: true, data: null };
  } catch (err) {
    return fail(err);
  }
}
