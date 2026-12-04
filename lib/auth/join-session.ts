import "server-only";
import type { MailSession } from "@/lib/session";
import { sessionKey } from "@/lib/server/session-key";

export const sameAddress = (a: Pick<MailSession, "email">, b: Pick<MailSession, "email">) =>
	a.email.trim().toLowerCase() === b.email.trim().toLowerCase();

export function joinSignedIn(session: MailSession, signedIn: MailSession[], active: MailSession | null): MailSession {
	const key = sessionKey(session);
	const again = signedIn.find((s) => sessionKey(s) === key);
	const donors = [again, active, ...signedIn].filter((s): s is MailSession => Boolean(s));
	const jevKey = donors.find((s) => s.jevKey)?.jevKey;
	const subqKey = donors.find((s) => s.subqKey)?.subqKey;
	return {
		...session,
		createdAt: again?.createdAt ?? session.createdAt,
		...(jevKey ? { jevKey } : {}),
		...(subqKey ? { subqKey } : {}),
	};
}
