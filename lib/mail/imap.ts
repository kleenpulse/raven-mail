import "server-only";
import { Readable } from "node:stream";
import {
  ImapFlow,
  type FetchMessageObject,
  type FetchQueryObject,
  type ListResponse,
  type SearchObject,
} from "imapflow";
import { simpleParser, type AddressObject, type Attachment } from "mailparser";
import type { MailSession } from "@/lib/session";
import type {
  AttachmentMeta,
  MailAddress,
  MailFolder,
  MailFlags,
  MailMessage,
  MailSummary,
  MailThread,
} from "@/lib/mail/types";
import { threadHeaderIds } from "@/lib/mail/thread";
import { labelSpecialUse, resolveSpecialFolder, shortFolderName } from "@/lib/mail/folders";
import { hasRemoteContent, sanitizeBody } from "@/lib/mail/sanitize";
import { attachmentSections, hasAttachments } from "@/lib/mail/mime";
import { listHeaders, parseHeaderBlock, parseReferences } from "@/lib/mail/headers";
import { fetchPreviews } from "@/lib/mail/preview";
import { accepted } from "@/lib/mail/refused";
import { detectArrivals } from "@/lib/mail/arrivals";
import { planPreload, type PreloadResult } from "@/lib/mail/preload";
import { isLoopbackHost } from "@/lib/auth/ip";
import { sessionKey } from "@/lib/server/session-key";
import { recallAttachment, rememberAttachment } from "@/lib/mail/attachment-cache";
import { createKeyedSemaphore } from "@/lib/server/semaphore";
import { createTtlCache } from "@/lib/server/cache";
import { timePhase } from "@/lib/server/request-timing";
import { acceptTerms, neededTerms, parseQuery, termKey, type Term } from "@/lib/search/text";

const connections = createKeyedSemaphore(4);
const downloads = createKeyedSemaphore(2);
const folderIndex = createTtlCache<MailFolder[]>({ ttlMs: 5 * 60_000, maxEntries: 100 });

function createClient(session: MailSession): ImapFlow {
  const plain = !session.imap.secure;
  const client = new ImapFlow({
    host: session.imap.host,
    port: session.imap.port,
    secure: session.imap.secure,
    doSTARTTLS: plain && !isLoopbackHost(session.imap.host) ? true : undefined,
    auth: {
      user: session.email,
      pass: session.password,
    },
    logger: false,
    disableAutoIdle: true,
    clientInfo: { os: process.platform },
    tls: {
      rejectUnauthorized: process.env.IMAP_REJECT_UNAUTHORIZED !== "false",
    },
    socketTimeout: 30_000,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    connectionTimeout: CONNECT_TIMEOUT_MS,
  });
  client.on("error", () => undefined);
  return client;
}

export const CONNECT_TIMEOUT_MS = 8_000;
export const CONNECT_ATTEMPTS = 2;
const STALLED = new Set(["CONNECT_TIMEOUT", "GREETING_TIMEOUT", "ETIMEOUT", "ETIMEDOUT", "ECONNRESET", "EPIPE"]);

export function isStalledConnect(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const { code, authenticationFailed } = err as { code?: unknown; authenticationFailed?: unknown };
  return !authenticationFailed && typeof code === "string" && STALLED.has(code);
}

async function connectClient(session: MailSession, signal?: AbortSignal): Promise<ImapFlow> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    const client = createClient(session);
    const abort = () => client.close();
    signal?.addEventListener("abort", abort, { once: true });
    try {
      await client.connect();
      return client;
    } catch (err) {
      client.close();
      if (attempt >= CONNECT_ATTEMPTS || signal?.aborted || !isStalledConnect(err)) throw err;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }
}

function holdClient(client: ImapFlow, free: () => void): { client: ImapFlow; release: () => void } {
  let released = false;
  return {
    client,
    release: () => {
      if (released) return;
      released = true;
      if (client.usable) client.logout().catch(() => client.close());
      else client.close();
      free();
    },
  };
}

export async function withClient<T>(session: MailSession, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const free = await timePhase("wait", () => connections.acquire(sessionKey(session)));
  try {
    const client = await timePhase("connect", () => connectClient(session));
    try {
      return await fn(client);
    } finally {
      client.logout().catch(() => client.close());
    }
  } finally {
    free();
  }
}

export async function acquireClient(session: MailSession): Promise<{ client: ImapFlow; release: () => void }> {
  const free = await connections.acquire(sessionKey(session));
  return holdClient(createClient(session), free);
}

export async function openClient(
  session: MailSession,
  { signal, onSlot }: { signal?: AbortSignal; onSlot?: () => void } = {},
): Promise<{ client: ImapFlow; release: () => void }> {
  const free = await timePhase("wait", () => connections.acquire(sessionKey(session)));
  onSlot?.();
  try {
    return holdClient(await timePhase("connect", () => connectClient(session, signal)), free);
  } catch (err) {
    free();
    throw err;
  }
}

export async function withMailbox<T>(
  session: MailSession,
  mailbox: string,
  fn: (client: ImapFlow) => Promise<T>,
  { readOnly = false }: { readOnly?: boolean } = {},
): Promise<T> {
  return withClient(session, async (client) => {
    const lock = await timePhase("open", () => client.getMailboxLock(mailbox, { readOnly }));
    try {
      return await fn(client);
    } finally {
      lock.release();
    }
  });
}

export function toFolders(list: ListResponse[]): MailFolder[] {
  const folders: MailFolder[] = [];
  for (const entry of list) {
    if (
      entry.flags?.has("\\Noselect") ||
      entry.flags?.has("\\NonExistent") ||
      entry.flags?.has("\\Nonexistent")
    ) {
      continue;
    }
    const delimiter = entry.delimiter ?? ".";
    folders.push({
      path: entry.path,
      name: shortFolderName(entry.path, delimiter),
      delimiter,
      specialUse: labelSpecialUse(entry.path, delimiter, entry.specialUse as string | undefined),
      unread: entry.status?.unseen ?? 0,
      total: entry.status?.messages ?? 0,
      isParent: entry.flags?.has("\\HasChildren") ?? false,
    });
  }
  const inbox = folders.find((f) => f.specialUse === "\\Inbox" || f.path.toUpperCase() === "INBOX");
  if (inbox) {
    folders.splice(folders.indexOf(inbox), 1);
    folders.unshift(inbox);
  }
  return folders;
}

export async function listFolders(session: MailSession): Promise<MailFolder[]> {
  return withClient(session, async (client) =>
    toFolders(await timePhase("list", () => client.list({ statusQuery: { messages: true, unseen: true } }))),
  );
}

export async function resolveSpecial(
  session: MailSession,
  role: NonNullable<MailFolder["specialUse"]>,
): Promise<string | null> {
  const folders = await folderIndex.get(sessionKey(session), () =>
    withClient(session, async (client) => toFolders(await timePhase("list", () => client.list({ listOnly: true })))),
  );
  return resolveSpecialFolder(folders, role);
}

function toIsoDate(value: Date | string | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function addresses(value: AddressObject | AddressObject[] | undefined): MailAddress[] {
  if (!value) return [];
  const groups = Array.isArray(value) ? value : [value];
  const result: MailAddress[] = [];
  for (const group of groups) {
    for (const a of group.value ?? []) {
      if (a.address) result.push({ name: a.name || undefined, address: a.address });
    }
  }
  return result;
}

function flagsOf(source: { flags?: Set<string> }): MailFlags {
  const has = (flag: string) => source.flags?.has(flag) ?? false;
  return {
    seen: has("\\Seen"),
    flagged: has("\\Flagged"),
    answered: has("\\Answered"),
    draft: has("\\Draft"),
  };
}

const SUMMARY_QUERY: FetchQueryObject = {
  uid: true,
  envelope: true,
  flags: true,
  internalDate: true,
  bodyStructure: true,
  size: true,
  threadId: true,
  headers: ["references"],
};

function toSummary(msg: FetchMessageObject, folder: string, preview: string): MailSummary {
  const envelope = msg.envelope;
  const from = envelope?.from?.[0];
  return {
    uid: String(msg.uid),
    folder,
    subject: envelope?.subject || "(no subject)",
    from: { name: from?.name || undefined, address: from?.address ?? "" },
    to: (envelope?.to ?? []).map((a) => ({ name: a.name || undefined, address: a.address ?? "" })),
    preview,
    date: toIsoDate(msg.internalDate ?? envelope?.date),
    flags: flagsOf(msg),
    hasAttachments: hasAttachments(msg.bodyStructure),
    messageId: envelope?.messageId,
    inReplyTo: envelope?.inReplyTo,
    references: parseReferences(parseHeaderBlock(msg.headers).get("references")),
    threadId: msg.threadId,
  };
}

const MAX_SEARCH_TERMS = 6;

function termCriterion(t: Term, plainCriterion: (token: string) => SearchObject): SearchObject {
  switch (t.field) {
    case "from":
      return { from: t.token };
    case "to":
      return { or: [{ to: t.token }, { cc: t.token }] };
    case "subject":
      return { subject: t.token };
    default:
      return plainCriterion(t.token);
  }
}

export async function searchTerms(
  client: ImapFlow,
  query: string | string[],
  plainCriterion: (token: string) => SearchObject,
): Promise<number[]> {
  const terms = parseQuery(query).slice(0, MAX_SEARCH_TERMS);
  const sets = new Map<string, Set<number>>();
  for (const t of neededTerms(terms)) {
    const found = await client.search(termCriterion(t, plainCriterion), { uid: true });
    sets.set(termKey(t), new Set(Array.isArray(found) ? found : []));
  }
  return acceptTerms(terms, (t) => sets.get(termKey(t)) ?? new Set<number>()).keys;
}

export async function listMessages(
  session: MailSession,
  folder: string,
  opts: { limit?: number; before?: number; search?: string } = {},
): Promise<{ messages: MailSummary[]; count: number }> {
  const limit = Math.min(Math.max(opts.limit ?? 40, 1), 100);
  return withMailbox(
    session,
    folder,
    async (client) => {
      const mailbox = client.mailbox;
      const exists = mailbox ? mailbox.exists : 0;
      const query = opts.search?.trim();
      let fetched: FetchMessageObject[] = [];
      let count = exists;

      if (query || opts.before) {
        const found = await timePhase("search", () =>
          query
            ? searchTerms(client, query, (t) => ({ or: [{ subject: t }, { body: t }, { from: t }, { to: t }] }))
            : client.search({ uid: `1:${Math.max(1, opts.before! - 1)}` }, { uid: true }),
        );
        const uids = (Array.isArray(found) ? found : []).sort((a, b) => b - a);
        if (query) count = uids.length;
        const before = opts.before;
        const page = (before ? uids.filter((u) => u < before) : uids).slice(0, limit);
        if (page.length) fetched = await timePhase("fetch", () => client.fetchAll(page, SUMMARY_QUERY, { uid: true }));
      } else if (exists > 0) {
        const range = `${Math.max(1, exists - limit + 1)}:${exists}`;
        fetched = await timePhase("fetch", () => client.fetchAll(range, SUMMARY_QUERY));
      }

      const scope = `${sessionKey(session)}:${folder}:${mailbox ? String(mailbox.uidValidity) : "0"}`;
      const previews = await timePhase("previews", () => fetchPreviews(client, scope, fetched));
      const messages = fetched
        .map((m) => toSummary(m, folder, previews.get(m.uid) ?? ""))
        .sort((a, b) => +new Date(b.date) - +new Date(a.date) || Number(b.uid) - Number(a.uid));
      return { messages, count };
    },
    { readOnly: true },
  );
}

export const ARRIVALS_LIMIT = 10;

export async function listArrivals(
  session: MailSession,
  since: number | null,
  { limit = ARRIVALS_LIMIT, previews = false }: { limit?: number; previews?: boolean } = {},
): Promise<{ arrivals: MailSummary[]; watermark: number | null }> {
  return withMailbox(
    session,
    "INBOX",
    async (client) => {
      const { exists = 0, uidNext, uidValidity = 0 } = client.mailbox || {};
      const last = uidNext ? uidNext - 1 : 0;
      if (last && last === since) return { arrivals: [], watermark: last };

      const range = `${Math.max(1, exists - limit + 1)}:${exists}`;
      const fetched = exists > 0 ? await timePhase("fetch", () => client.fetchAll(range, SUMMARY_QUERY)) : [];
      const { arrivals } = detectArrivals(since, fetched.map((m) => toSummary(m, "INBOX", "")));
      const watermark = Math.max(last, ...fetched.map((m) => m.uid)) || since;
      if (!previews || !arrivals.length) return { arrivals, watermark };

      const wanted = new Set(arrivals.map((m) => m.uid));
      const scope = `${sessionKey(session)}:INBOX:${uidValidity}`;
      const texts = await timePhase("previews", () => fetchPreviews(client, scope, fetched.filter((m) => wanted.has(String(m.uid)))));
      return { arrivals: arrivals.map((m) => ({ ...m, preview: texts.get(Number(m.uid)) ?? "" })), watermark };
    },
    { readOnly: true },
  );
}

const INLINE_IMAGES_BUDGET = 20 * 1024 * 1024;
const CID_LINK = /(["'])\s*cid:([^"'<>]{1,256})\1|\bcid:([^"'\s<>()&]{1,256})/g;

function inlineCidImages(html: string, attachments: Attachment[], budget: number): string {
  const images = new Map<string, Attachment>();
  for (const a of attachments) {
    if (a.cid && a.content && a.contentType.startsWith("image/") && !images.has(a.cid)) images.set(a.cid, a);
  }
  if (images.size === 0) return html;
  const urls = new Map<string, string>();
  let left = budget;
  return html.replace(CID_LINK, (link: string, quote = "", quoted?: string, bare?: string) => {
    const cid = quoted?.trim() ?? bare ?? "";
    const image = images.get(cid);
    if (!image) return link;
    const url = urls.get(cid) ?? `data:${image.contentType};base64,${image.content.toString("base64")}`;
    urls.set(cid, url);
    if (url.length > left) return link;
    left -= url.length;
    return quote + url + quote;
  });
}

const MESSAGE_QUERY: FetchQueryObject = {
  envelope: true,
  flags: true,
  uid: true,
  source: true,
  internalDate: true,
  bodyStructure: true,
  threadId: true,
};

function charsetOf(a: Attachment): string | undefined {
  const header = a.headers?.get("content-type");
  const params = header && typeof header === "object" && "params" in header ? header.params : undefined;
  const charset = params && "charset" in params ? params.charset : undefined;
  return typeof charset === "string" ? charset : undefined;
}

async function toMailMessage(
  msg: FetchMessageObject,
  source: Buffer,
  folder: string,
  owner?: string,
): Promise<MailMessage> {
  const parsed = await simpleParser(source, { keepCidLinks: true });
  const envelope = msg.envelope;
  const parsedAttachments = parsed.attachments ?? [];
  const sections = attachmentSections(parsedAttachments, msg.bodyStructure);
  const listed = parsedAttachments
    .map((a, i) => ({ a, part: sections[i] }))
    .filter(({ a }) => !a.cid || !/inline/i.test(a.contentDisposition ?? ""));
  if (owner) {
    for (const { a, part } of listed) {
      if (!part || !a.content) continue;
      rememberAttachment(owner, folder, String(msg.uid), part, {
        bytes: a.content,
        filename: a.filename,
        contentType: a.contentType,
        charset: charsetOf(a),
      });
    }
  }
  const attachments: AttachmentMeta[] = listed.map(({ a, part }) => ({
    filename: a.filename ?? "attachment",
    contentType: a.contentType,
    size: a.size ?? a.content?.length ?? 0,
    contentId: a.cid,
    part,
  }));

  const rawHtml = typeof parsed.html === "string" ? parsed.html : "";
  const budget = Math.max(source.length, INLINE_IMAGES_BUDGET);
  const html = rawHtml ? sanitizeBody(inlineCidImages(rawHtml, parsedAttachments, budget)) : "";

  const headers: Record<string, string> = {};
  for (const [key, value] of parsed.headers) {
    if (key === "list") continue;
    headers[key] = Array.isArray(value) ? value.join(", ") : String(value);
  }
  Object.assign(headers, listHeaders(parsed.headerLines));

  const parsedTo = addresses(parsed.to);
  return {
    uid: String(msg.uid),
    folder,
    subject: parsed.subject || envelope?.subject || "(no subject)",
    from: {
      name: parsed.from?.value?.[0]?.name || envelope?.from?.[0]?.name || undefined,
      address: parsed.from?.value?.[0]?.address ?? envelope?.from?.[0]?.address ?? "",
    },
    to: parsedTo.length
      ? parsedTo
      : (envelope?.to ?? []).map((a) => ({ name: a.name || undefined, address: a.address ?? "" })),
    cc: addresses(parsed.cc),
    bcc: addresses(parsed.bcc),
    replyTo: addresses(parsed.replyTo)[0],
    date: toIsoDate(msg.internalDate ?? parsed.date),
    flags: flagsOf(msg),
    text: parsed.text ?? "",
    html,
    attachments,
    messageId: parsed.messageId ?? envelope?.messageId,
    inReplyTo: parsed.inReplyTo ?? envelope?.inReplyTo,
    references: parsed.references
      ? Array.isArray(parsed.references)
        ? parsed.references
        : String(parsed.references).split(/\s+/).filter(Boolean)
      : undefined,
    threadId: msg.threadId,
    headers,
    remoteContent: hasRemoteContent(html),
  };
}

export async function getMessage(session: MailSession, folder: string, uid: string): Promise<MailMessage> {
  const msg = await withMailbox(
    session,
    folder,
    (client) => timePhase("fetch", () => client.fetchOne(uid, MESSAGE_QUERY, { uid: true })),
    { readOnly: true },
  );
  if (!msg || !msg.source) {
    throw new Error("Message not found");
  }
  const source = msg.source;
  return timePhase("parse", () => toMailMessage(msg, source, folder, sessionKey(session)));
}

export async function getUnsubscribeHeaders(session: MailSession, folder: string, uid: string): Promise<Record<string, string>> {
  const msg = await withMailbox(
    session,
    folder,
    (client) => client.fetchOne(uid, { uid: true, headers: ["list-unsubscribe", "list-unsubscribe-post"] }, { uid: true }),
    { readOnly: true },
  );
  if (!msg) throw new Error("Message not found");
  return Object.fromEntries(parseHeaderBlock(msg.headers));
}

export async function getMessages(
  session: MailSession,
  folder: string,
  uids: number[],
  signal?: AbortSignal,
): Promise<PreloadResult> {
  const { fetched, skipped } = await withMailbox(
    session,
    folder,
    async (client) => {
      const sized = await timePhase("fetch", () => client.fetchAll(uids, { uid: true, size: true }, { uid: true }));
      const found = new Set(sized.map((m) => m.uid));
      const { take, tooBig } = planPreload(sized.map((m) => ({ uid: m.uid, size: m.size ?? Infinity })));
      const skipped = [...uids.filter((uid) => !found.has(uid)), ...tooBig];
      if (take.length === 0 || signal?.aborted) return { fetched: [], skipped };
      return { fetched: await timePhase("fetch", () => client.fetchAll(take, MESSAGE_QUERY, { uid: true })), skipped };
    },
    { readOnly: true },
  );

  const messages: MailMessage[] = [];
  const owner = sessionKey(session);
  for (const msg of fetched) {
    if (signal?.aborted) break;
    try {
      const source = msg.source;
      if (!source) throw new Error("Message not found");
      messages.push(await timePhase("parse", () => toMailMessage(msg, source, folder, owner)));
    } catch {
      skipped.push(msg.uid);
    }
  }
  return { messages, skipped: skipped.map(String) };
}

export type AttachmentDownload = {
  body: ReadableStream<Uint8Array>;
  filename?: string;
  contentType?: string;
  charset?: string;
  size?: number;
  timings: Record<string, number>;
};

export const DOWNLOAD_CHUNK_BYTES = 1024 * 1024;

export async function downloadAttachment(
  session: MailSession,
  folder: string,
  uid: string,
  part: string,
  signal?: AbortSignal,
): Promise<AttachmentDownload> {
  const started = performance.now();
  const kept = recallAttachment(sessionKey(session), folder, uid, part);
  if (kept) {
    const { bytes, filename, contentType, charset } = kept;
    return {
      body: new Blob([bytes as Uint8Array<ArrayBuffer>]).stream(),
      filename,
      contentType,
      charset,
      size: bytes.byteLength,
      timings: { memory: performance.now() - started },
    };
  }
  let mark = started;
  const lap = () => {
    const now = performance.now();
    const ms = now - mark;
    mark = now;
    return ms;
  };
  const freeDownload = await downloads.acquire(sessionKey(session));
  let release = () => {};
  let unlock: (() => void) | undefined;
  const done = () => {
    unlock?.();
    unlock = undefined;
    release();
    freeDownload();
  };
  try {
    let wait = 0;
    const held = await openClient(session, { signal, onSlot: () => (wait = lap()) });
    release = held.release;
    const client = held.client;
    const connect = lap();
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    unlock = () => lock.release();
    const open = lap();
    const { meta, content } = await client.download(uid, part, { uid: true, chunkSize: DOWNLOAD_CHUNK_BYTES });
    const first = lap();
    if (!content) throw new Error("Attachment not found");
    content.once("close", done);
    content.once("error", done);
    signal?.addEventListener("abort", () => content.destroy(), { once: true });
    return {
      body: Readable.toWeb(content) as unknown as ReadableStream<Uint8Array>,
      filename: meta.filename || undefined,
      contentType: meta.contentType || undefined,
      charset: meta.charset || undefined,
      timings: { wait, connect, open, first },
    };
  } catch (err) {
    done();
    throw err;
  }
}

export async function findUidByMessageId(
  session: MailSession,
  folder: string,
  messageId: string,
): Promise<string | null> {
  return withMailbox(
    session,
    folder,
    async (client) => {
      const found = await client.search({ header: { "message-id": messageId } }, { uid: true });
      const uid = (Array.isArray(found) ? found : []).sort((a, b) => b - a)[0];
      return uid ? String(uid) : null;
    },
    { readOnly: true },
  );
}

const THREAD_LIMIT = 50;
const THREAD_SINCE_MS = 180 * 86_400_000;

export async function getThread(
  session: MailSession,
  folder: string,
  uid: string,
  signal?: AbortSignal,
): Promise<MailThread> {
  const [inbox, sent] = await Promise.all([resolveSpecial(session, "\\Inbox"), resolveSpecial(session, "\\Sent")]);
  const other = folder === sent ? (inbox ?? "INBOX") : sent;
  const folders = [...new Set([folder, other].filter((f): f is string => Boolean(f)))];

  const { client, release } = await openClient(session, { signal });
  const abort = () => client.close();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    return await threadOn(client, session, folder, uid, folders);
  } finally {
    signal?.removeEventListener("abort", abort);
    release();
  }
}

async function inMailbox<T>(client: ImapFlow, path: string, fn: () => Promise<T>): Promise<T> {
  const lock = await timePhase("open", () => client.getMailboxLock(path, { readOnly: true }));
  try {
    return await fn();
  } finally {
    lock.release();
  }
}

async function threadOn(
  client: ImapFlow,
  session: MailSession,
  folder: string,
  uid: string,
  folders: string[],
): Promise<MailThread> {
  const anchor = await inMailbox(client, folder, () =>
    timePhase("fetch", () =>
      client.fetchOne(uid, { uid: true, envelope: true, internalDate: true, threadId: true, headers: ["references"] }, { uid: true }),
    ),
  );
  if (!anchor) throw new Error("Message not found");

  let criteria: SearchObject;
  if (anchor.threadId) {
    criteria = { threadId: anchor.threadId };
  } else {
    const ids = threadHeaderIds({
      messageId: anchor.envelope?.messageId,
      inReplyTo: anchor.envelope?.inReplyTo,
      references: parseReferences(parseHeaderBlock(anchor.headers).get("references")),
    });
    const root = ids[0];
    const self = anchor.envelope?.messageId;
    const any: SearchObject[] = [
      ...ids.map((id) => ({ header: { "message-id": id } })),
      ...(root ? [{ header: { references: root } }] : []),
      ...(self ? [{ header: { "in-reply-to": self } }] : []),
    ];
    if (any.length === 0) return { messages: [] };
    const since = new Date(new Date(anchor.internalDate ?? Date.now()).getTime() - THREAD_SINCE_MS);
    criteria = { since, ...(any.length === 1 ? any[0] : { or: any }) };
  }

  const found: MailSummary[] = [];
  for (const path of folders) {
    found.push(
      ...(await inMailbox(client, path, async () => {
        const hits = await timePhase("search", () => client.search(criteria, { uid: true }));
        const uids = (Array.isArray(hits) ? hits : []).sort((a, b) => b - a).slice(0, THREAD_LIMIT);
        if (uids.length === 0) return [];
        const fetched = await timePhase("fetch", () => client.fetchAll(uids, SUMMARY_QUERY, { uid: true }));
        const mailbox = client.mailbox;
        const scope = `${sessionKey(session)}:${path}:${mailbox ? String(mailbox.uidValidity) : "0"}`;
        const previews = await timePhase("previews", () => fetchPreviews(client, scope, fetched));
        return fetched.map((m) => toSummary(m, path, previews.get(m.uid) ?? ""));
      })),
    );
  }
  return { messages: dedupeThread(found, folder) };
}

function dedupeThread(found: MailSummary[], folder: string): MailSummary[] {
  const byId = new Map<string, MailSummary>();
  for (const m of found) {
    const id = m.messageId ?? `${m.folder}:${m.uid}`;
    const held = byId.get(id);
    if (!held || (held.folder !== folder && m.folder === folder)) byId.set(id, m);
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
    .slice(-THREAD_LIMIT);
}

export async function rulesBatch(
  session: MailSession,
  uids: string[] | null,
  limit: number,
): Promise<{ folder: string; uidValidity: string; messages: MailSummary[] }> {
  const folder = (await resolveSpecial(session, "\\Inbox")) ?? "INBOX";
  return withMailbox(
    session,
    folder,
    async (client) => {
      const mailbox = client.mailbox;
      const exists = mailbox ? mailbox.exists : 0;
      let fetched: FetchMessageObject[] = [];
      if (uids) {
        if (uids.length) fetched = await client.fetchAll(uids.join(","), SUMMARY_QUERY, { uid: true });
      } else if (exists > 0) {
        fetched = await client.fetchAll(`${Math.max(1, exists - limit + 1)}:${exists}`, SUMMARY_QUERY);
      }
      const uidValidity = mailbox ? String(mailbox.uidValidity) : "0";
      const previews = await fetchPreviews(client, `${sessionKey(session)}:${folder}:${uidValidity}`, fetched);
      return { folder, uidValidity, messages: fetched.map((m) => toSummary(m, folder, previews.get(m.uid) ?? "")) };
    },
    { readOnly: true },
  );
}

const MOVE = {
  refused: "Your mail server refused to move that. It is still in its old folder.",
  dropped: "The connection to your mail server dropped, so this may or may not have gone through. Check both folders.",
};
const DELETE = {
  refused: "Your mail server refused to delete that. It is still there.",
  dropped: "The connection to your mail server dropped, so this may or may not be deleted. Check the folder.",
};
const FLAG = {
  refused: "Your mail server refused that change.",
  dropped: "The connection to your mail server dropped, so that change may not be saved.",
};

export async function moveWithUids(
  session: MailSession,
  folder: string,
  uids: string[],
  destination: string,
): Promise<Map<string, string>> {
  const moved = new Map<string, string>();
  if (uids.length === 0) return moved;
  await withMailbox(session, folder, async (client) => {
    const { uidMap } = accepted(client, await client.messageMove(uids.join(","), destination, { uid: true }), MOVE);
    for (const [from, to] of uidMap ?? []) moved.set(String(from), String(to));
  });
  return moved;
}

export type ReplyCheck = { messageId: string; since: Date; needUid: boolean };
export type ReplyAnswer = { replied: boolean; sentUid?: string };

export async function findReplies(
  session: MailSession,
  checks: ReplyCheck[],
  signal?: AbortSignal,
): Promise<Map<string, ReplyAnswer>> {
  const answers = new Map<string, ReplyAnswer>();
  if (checks.length === 0 || signal?.aborted) return answers;
  const [inbox, sent] = await Promise.all([resolveSpecial(session, "\\Inbox"), resolveSpecial(session, "\\Sent")]);
  const { client, release } = await openClient(session, { signal });
  const abort = () => client.close();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    await inMailbox(client, inbox ?? "INBOX", async () => {
      for (const { messageId, since } of checks) {
        const criteria: SearchObject = {
          since,
          or: [{ header: { "in-reply-to": messageId } }, { header: { references: messageId } }],
        };
        const hits = await client.search(criteria, { uid: true });
        answers.set(messageId, { replied: Array.isArray(hits) && hits.length > 0 });
      }
    });
    const lookups = checks.filter((c) => c.needUid);
    if (sent && lookups.length) {
      await inMailbox(client, sent, async () => {
        for (const { messageId } of lookups) {
          const hits = await client.search({ header: { "message-id": messageId } }, { uid: true });
          const uid = (Array.isArray(hits) ? hits : []).sort((a, b) => b - a)[0];
          if (uid) answers.set(messageId, { ...answers.get(messageId)!, sentUid: String(uid) });
        }
      });
    }
    return answers;
  } catch (err) {
    if (signal?.aborted) return answers;
    throw err;
  } finally {
    signal?.removeEventListener("abort", abort);
    release();
  }
}

export async function expandThreadUids(
  session: MailSession,
  folder: string,
  uids: string[],
  threadIds: string[],
): Promise<string[]> {
  if (threadIds.length === 0) return uids;
  const criteria: SearchObject =
    threadIds.length === 1 ? { threadId: threadIds[0] } : { or: threadIds.map((threadId) => ({ threadId })) };
  const hits = await withMailbox(session, folder, (client) => client.search(criteria, { uid: true }), {
    readOnly: true,
  });
  return [...new Set([...uids, ...(Array.isArray(hits) ? hits : []).map(String)])];
}

export async function setFlags(
  session: MailSession,
  folder: string,
  uids: string[],
  changes: { add?: string[]; remove?: string[] },
): Promise<void> {
  if (uids.length === 0) return;
  await withMailbox(session, folder, async (client) => {
    if (changes.add?.length) {
      accepted(client, await client.messageFlagsAdd(uids.join(","), changes.add, { uid: true }), FLAG);
    }
    if (changes.remove?.length) {
      accepted(client, await client.messageFlagsRemove(uids.join(","), changes.remove, { uid: true }), FLAG);
    }
  });
}

export async function moveMessages(
  session: MailSession,
  folder: string,
  uids: string[],
  destination: string,
  { notJunk = false }: { notJunk?: boolean } = {},
): Promise<void> {
  if (uids.length === 0) return;
  await withMailbox(session, folder, async (client) => {
    if (notJunk) await reportNotJunk(client, uids.join(","));
    accepted(client, await client.messageMove(uids.join(","), destination, { uid: true }), MOVE);
  });
}

async function reportNotJunk(client: ImapFlow, set: string): Promise<void> {
  try {
    await client.messageFlagsRemove(set, ["$Junk"], { uid: true });
    await client.messageFlagsAdd(set, ["$NotJunk"], { uid: true });
  } catch {
  }
}

export async function deleteMessages(
  session: MailSession,
  folder: string,
  uids: string[],
  trashFolder: string | null,
): Promise<void> {
  if (uids.length === 0) return;
  if (trashFolder && trashFolder !== folder) {
    await moveMessages(session, folder, uids, trashFolder);
    return;
  }
  await withMailbox(session, folder, async (client) => {
    accepted(client, await client.messageDelete(uids.join(","), { uid: true }), DELETE);
  });
}

export async function appendRaw(
  session: MailSession,
  mailbox: string,
  raw: Buffer,
  flags: string[] = ["\\Seen"],
): Promise<{ uid?: string }> {
  return withClient(session, async (client) => {
    const res = await client.append(mailbox, raw, flags);
    return res && res.uid ? { uid: String(res.uid) } : {};
  });
}

export async function verifyCredentials(session: MailSession): Promise<void> {
  await withClient(session, async (client) => {
    await client.noop();
  });
}
