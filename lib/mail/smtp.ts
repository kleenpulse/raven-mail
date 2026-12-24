import "server-only";
import { Readable } from "node:stream";
import nodemailer from "nodemailer";
import { SendCancelledError, throwIfCancelled } from "@/lib/mail/send-cancel";
import MailComposer from "nodemailer/lib/mail-composer";
import type { MailSession } from "@/lib/session";
import type { ComposeDraft } from "@/lib/mail/types";
import { isLoopbackHost } from "@/lib/auth/ip";
import { splitAddressList } from "@/lib/format";
import { failureOf } from "@/lib/scheduled/outcome";

export class SendUnsureError extends Error {
  constructor(cause: unknown) {
    super("The mail server didn't say if it took the message.", { cause });
    this.name = "SendUnsureError";
  }
}

export function messageIdFor(email: string, id: string): string {
  const domain = email.slice(email.lastIndexOf("@") + 1).replace(/[^A-Za-z0-9.-]/g, "");
  return `<${id}@${domain || "localhost"}>`;
}

function createTransport(session: MailSession) {
  return nodemailer.createTransport({
    host: session.smtp.host,
    port: session.smtp.port,
    secure: session.smtp.secure,
    requireTLS: !session.smtp.secure && !isLoopbackHost(session.smtp.host),
    auth: {
      user: session.email,
      pass: session.password,
    },
    tls: {
      rejectUnauthorized: process.env.SMTP_REJECT_UNAUTHORIZED !== "false",
    },
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
  });
}

function parseAddressList(raw: string): ({ name: string; address: string } | string)[] {
  return splitAddressList(raw).map((a) => (a.name ? { name: a.name, address: a.address } : a.address));
}

export async function buildRawMessage(
  session: MailSession,
  draft: ComposeDraft,
  { keepBcc = false, messageId: fixedId, date = new Date() }: { keepBcc?: boolean; messageId?: string; date?: Date } = {},
): Promise<{ raw: Buffer; envelope: { from: string; to: string[] }; messageId: string }> {
  const from = session.displayName
    ? { name: session.displayName, address: session.email }
    : session.email;

  const mail = new MailComposer({
    from,
    to: parseAddressList(draft.to),
    cc: draft.cc ? parseAddressList(draft.cc) : undefined,
    bcc: draft.bcc ? parseAddressList(draft.bcc) : undefined,
    subject: draft.subject || "(no subject)",
    text: draft.text,
    html: draft.html || undefined,
    inReplyTo: draft.inReplyTo,
    references: draft.references?.join(" "),
    attachments: (draft.attachments ?? []).map((a) => ({
      filename: a.filename,
      contentType: a.contentType,
      content: Buffer.from(a.contentBase64, "base64"),
      ...(a.cid ? { cid: a.cid } : {}),
    })),
    date,
    ...(fixedId ? { messageId: fixedId } : {}),
  }).compile();
  mail.keepBcc = keepBcc;
  const messageId = mail.messageId();

  const raw = await new Promise<Buffer>((resolve, reject) => {
    mail.build((err: Error | null, message: Buffer) => {
      if (err) reject(err);
      else resolve(message);
    });
  });

  const envelope = mail.getEnvelope();
  const fromAddress = typeof envelope.from === "string" && envelope.from ? envelope.from : session.email;
  return {
    raw,
    envelope: { from: fromAddress, to: envelope.to ?? [] },
    messageId,
  };
}

const SLICE = 16 * 1024;
const LAST = 512;

function untilCancelled(raw: Buffer, signal: AbortSignal): { stream: Readable; allGiven: () => boolean } {
  let at = 0;
  const stream = new Readable({
    highWaterMark: SLICE,
    read() {
      if (at >= raw.length) return void this.push(null);
      if (signal.aborted) return void this.destroy(new SendCancelledError());
      const left = raw.length - at;
      const end = left <= LAST ? raw.length : Math.min(at + SLICE, raw.length - LAST);
      const slice = raw.subarray(at, end);
      at = end;
      this.push(slice);
    },
  });
  return { stream, allGiven: () => at >= raw.length };
}

export async function sendRaw(
  session: MailSession,
  raw: Buffer,
  envelope: { from: string; to: string[] },
  signal?: AbortSignal,
): Promise<void> {
  throwIfCancelled(signal);
  const transport = createTransport(session);
  const gate = signal ? untilCancelled(raw, signal) : null;
  try {
    await transport.sendMail({ envelope, raw: gate?.stream ?? raw });
  } catch (err) {
    if (gate?.stream.errored instanceof SendCancelledError) throw gate.stream.errored;
    if (gate?.allGiven() && failureOf(err) === "unsure") throw new SendUnsureError(err);
    throw err;
  }
}

export async function verifySmtp(session: MailSession): Promise<void> {
  const transport = createTransport(session);
  await transport.verify();
}

export function serverSavesSentCopy(session: MailSession): boolean {
  if (session.provider === "gmail" || session.provider === "outlook") return true;
  return /(^|\.)(gmail\.com|googlemail\.com|office365\.com|outlook\.com)$/i.test(session.smtp.host);
}
