import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { ProviderId, ServerEndpoint } from "@/lib/providers";
import { sessionKey } from "@/lib/server/session-key";

export const SESSION_COOKIE = "em_session";
export const ACCOUNT_COOKIE_PREFIX = "em_acct_";
export const ACTIVE_COOKIE = "em_active";

const ACCOUNT_KEY = /^[A-Za-z0-9_-]{22}$/;

export type MailSession = {
  email: string;
  displayName: string;
  provider: ProviderId;
  password: string;
  imap: ServerEndpoint;
  smtp: ServerEndpoint;
  createdAt: number;
  issuedAt?: number;
  /** The user's own TypeSafe key (BYOK). Lives and dies with this cookie. */
  jevKey?: string;
  subqKey?: string;
  /** Dev-only local mailbox — set by devLoginAction, never honored in production. */
  dev?: boolean;
};

function getKey(): Buffer {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    // The cookie carries mailbox passwords; a guessable key is not a fallback.
    if (process.env.NODE_ENV === "production") {
      throw new Error("SESSION_SECRET must be set (32+ chars) in production.");
    }
    return createHash("sha256").update("dev-only-session-secret-change-me-in-production-32b").digest();
  }
  return createHash("sha256").update(secret).digest();
}

export function encryptSession(session: MailSession): string {
  const key = getKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const payload = Buffer.from(JSON.stringify(session), "utf8");
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptSession(token: string): MailSession | null {
  try {
    const key = getKey();
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const data = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    const session = JSON.parse(decrypted.toString("utf8")) as MailSession;
    if (!session.email || !session.imap?.host || !session.smtp?.host) return null;
    return session;
  } catch {
    return null;
  }
}

export function isAccountKey(value: unknown): value is string {
  return typeof value === "string" && ACCOUNT_KEY.test(value);
}

const accountCookie = (key: string) => `${ACCOUNT_COOKIE_PREFIX}${key}`;

type CookieStore = Awaited<ReturnType<typeof cookies>>;

function legacySession(store: CookieStore): MailSession | null {
  const token = store.get(SESSION_COOKIE)?.value;
  return token ? decryptSession(token) : null;
}

function readJar(store: CookieStore): Map<string, MailSession> {
  const found: [string, MailSession][] = [];
  for (const { name, value } of store.getAll()) {
    if (!name.startsWith(ACCOUNT_COOKIE_PREFIX)) continue;
    const session = decryptSession(value);
    if (session && accountCookie(sessionKey(session)) === name) found.push([sessionKey(session), session]);
  }
  const legacy = legacySession(store);
  if (legacy && !found.some(([key]) => key === sessionKey(legacy))) found.push([sessionKey(legacy), legacy]);
  found.sort(([aKey, a], [bKey, b]) => a.createdAt - b.createdAt || aKey.localeCompare(bKey));
  return new Map(found);
}

export async function listSessions(): Promise<MailSession[]> {
  return [...readJar(await cookies()).values()];
}

export async function getSession(account?: string): Promise<MailSession | null> {
  const store = await cookies();
  const jar = readJar(store);
  if (account !== undefined) return jar.get(account) ?? null;
  const active = store.get(ACTIVE_COOKIE)?.value;
  return (active ? jar.get(active) : undefined) ?? jar.values().next().value ?? null;
}

export const SESSION_MAX_AGE_S = 60 * 60 * 24 * 14;
export const RENEW_AFTER_MS = 1000 * 60 * 60 * 24;

const cookieOptions = () =>
  ({
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_S,
  }) as const;

export async function setSession(session: MailSession): Promise<void> {
  const store = await cookies();
  const key = sessionKey(session);
  const legacy = legacySession(store);
  store.set(accountCookie(key), encryptSession({ ...session, issuedAt: Date.now() }), cookieOptions());
  if (store.has(SESSION_COOKIE) && (!legacy || sessionKey(legacy) === key)) store.delete(SESSION_COOKIE);
  const active = store.get(ACTIVE_COOKIE)?.value;
  if (!active || active === key || !readJar(store).has(active)) store.set(ACTIVE_COOKIE, key, cookieOptions());
}

export async function activateSession(session: MailSession): Promise<void> {
  const store = await cookies();
  store.set(ACTIVE_COOKIE, sessionKey(session), cookieOptions());
}

export function needsRenewal(session: MailSession, now = Date.now()): boolean {
  return session.issuedAt === undefined || now - session.issuedAt >= RENEW_AFTER_MS;
}

export async function renewSession(session: MailSession): Promise<void> {
  if (needsRenewal(session) || !(await cookies()).has(accountCookie(sessionKey(session)))) await setSession(session);
}

export async function removeSession(account: string): Promise<MailSession[]> {
  const store = await cookies();
  const legacy = legacySession(store);
  const rest = [...readJar(store)].filter(([key]) => key !== account);
  store.delete(accountCookie(account));
  if (legacy && sessionKey(legacy) === account) store.delete(SESSION_COOKIE);
  const active = store.get(ACTIVE_COOKIE)?.value;
  const next = rest[0]?.[0];
  if (!next) store.delete(ACTIVE_COOKIE);
  else if (!active || active === account || !rest.some(([key]) => key === active)) store.set(ACTIVE_COOKIE, next, cookieOptions());
  return rest.map(([, session]) => session);
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  for (const { name } of store.getAll()) {
    if (name.startsWith(ACCOUNT_COOKIE_PREFIX)) store.delete(name);
  }
  store.delete(SESSION_COOKIE);
  store.delete(ACTIVE_COOKIE);
}
