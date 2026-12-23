import "server-only";
import { devReaderMessage, mailError } from "@/lib/api/mail-read";
import { devGetThread, isDevSession } from "@/lib/mail/dev-store";
import { getMessage, getThread } from "@/lib/mail/imap";
import { htmlToText } from "@/lib/mail/mime";
import type { MailMessage, MailSummary, MailThread } from "@/lib/mail/types";
import type { MailSession } from "@/lib/session";
import type { ThreadEntry } from "@/lib/subq/writing";

const THREAD_TIMEOUT_MS = 8_000;
export const MAX_MESSAGES = 8;

function entry(message: MailMessage): ThreadEntry {
  const body = message.text.trim() ? message.text : htmlToText(message.html);
  return { from: message.from, to: message.to, date: message.date, subject: message.subject, body };
}

async function load(session: MailSession, folder: string, uid: string): Promise<MailMessage> {
  return isDevSession(session) ? devReaderMessage(folder, uid) : getMessage(session, folder, uid);
}

async function siblings(session: MailSession, folder: string, uid: string, signal: AbortSignal): Promise<MailSummary[]> {
  if (isDevSession(session)) return devGetThread(folder, uid).messages;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(THREAD_TIMEOUT_MS)]);
  const thread: MailThread = await getThread(session, folder, uid, deadline).catch(() => ({ messages: [] }));
  return thread.messages;
}

export async function threadEntries(
  session: MailSession,
  folder: string,
  uid: string,
  { signal, untilOpened = false }: { signal: AbortSignal; untilOpened?: boolean },
): Promise<ThreadEntry[]> {
  const opened = await load(session, folder, uid).catch(mailError);
  const isOpened = (m: MailSummary) => m.folder === folder && m.uid === uid;
  const listed = (await siblings(session, folder, uid, signal)).filter((m) => !untilOpened || isOpened(m) || m.date <= opened.date);
  const thread = listed.some(isOpened) ? listed : [...listed, null];
  const entries: ThreadEntry[] = [];
  for (const m of thread.slice(-MAX_MESSAGES)) {
    if (signal.aborted) break;
    if (m === null || isOpened(m)) {
      entries.push(entry(opened));
      continue;
    }
    const full = await load(session, m.folder, m.uid).catch(() => null);
    entries.push(full ? entry(full) : { from: m.from, to: m.to, date: m.date, subject: m.subject, body: m.preview });
  }
  if (!entries.length) entries.push(entry(opened));
  return entries;
}
