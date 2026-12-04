import { ACCOUNT_COOKIE_PREFIX, encryptSession, type MailSession } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";
import { cookieState } from "../state";

/** A dev-mailbox session. Unique email per call keeps per-session rate limiters apart. */
export function makeSession(over: Partial<MailSession> = {}): MailSession {
	return {
		email: `t-${crypto.randomUUID()}@dev.local`,
		displayName: "Test User",
		provider: "custom" as MailSession["provider"],
		password: "dev",
		imap: { host: "dev.local", port: 993, secure: true },
		smtp: { host: "dev.local", port: 465, secure: true },
		createdAt: Date.now(),
		dev: true,
		...over,
	} as MailSession;
}

export const accountCookie = (session: MailSession) => `${ACCOUNT_COOKIE_PREFIX}${sessionKey(session)}`;

export function sessionCookie(session: MailSession = makeSession()): string {
	return `${accountCookie(session)}=${encryptSession(session)}`;
}

export function signIn(session: MailSession = makeSession()): MailSession {
	cookieState.set(accountCookie(session), encryptSession(session));
	return session;
}
