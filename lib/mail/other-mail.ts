import { create } from "zustand";
import { onAccountBind } from "@/lib/account-bind";
import type { MailSummary } from "@/lib/mail/types";

export type MailboxTag = { key: string; email: string };
export type OtherArrivals = { mailbox: MailboxTag; messages: MailSummary[] };

type OtherMail = {
	unread: Readonly<Record<string, number>>;
	fresh: Readonly<Record<string, number>>;
	leaving: readonly string[];
};

export const useOtherMail = create<OtherMail>(() => ({ unread: {}, fresh: {}, leaving: [] }));

const listeners = new Set<(news: OtherArrivals) => void>();

function without(counts: Readonly<Record<string, number>>, account: string): Readonly<Record<string, number>> {
	if (!(account in counts)) return counts;
	const rest = { ...counts };
	delete rest[account];
	return rest;
}

export function onOtherArrivals(listener: (news: OtherArrivals) => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

export function announceArrivals(news: OtherArrivals): void {
	if (!news.messages.length) return;
	const { key } = news.mailbox;
	useOtherMail.setState((s) => ({ fresh: { ...s.fresh, [key]: (s.fresh[key] ?? 0) + news.messages.length } }));
	for (const listener of [...listeners]) listener(news);
}

export function noteUnread(account: string, count: number): void {
	useOtherMail.setState((s) => (s.unread[account] === count ? s : { unread: { ...s.unread, [account]: count } }));
}

export function forgetUnread(account: string): void {
	useOtherMail.setState((s) => ({ unread: without(s.unread, account) }));
}

export function stopWatching(account: string): void {
	useOtherMail.setState((s) => (s.leaving.includes(account) ? s : { leaving: [...s.leaving, account] }));
}

export function resumeWatching(account: string): void {
	useOtherMail.setState((s) => (s.leaving.includes(account) ? { leaving: s.leaving.filter((key) => key !== account) } : s));
}

export function settleLeaving(signedIn: readonly string[]): void {
	useOtherMail.setState((s) => (s.leaving.every((key) => signedIn.includes(key)) ? s : { leaving: s.leaving.filter((key) => signedIn.includes(key)) }));
}

export function forgetOtherMail(account?: string): void {
	if (account === undefined) return useOtherMail.setState({ unread: {}, fresh: {}, leaving: [] });
	useOtherMail.setState((s) => ({ unread: without(s.unread, account), fresh: without(s.fresh, account) }));
}

export function otherMailNews(state: Pick<OtherMail, "fresh">, open: string): boolean {
	return Object.entries(state.fresh).some(([account, count]) => account !== open && count > 0);
}

onAccountBind((next) => useOtherMail.setState((s) => ({ fresh: without(s.fresh, next) })));
