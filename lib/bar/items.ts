import type { BarAction } from "@/lib/desktop/bar";
import { looksLikeQuestion } from "@/lib/jev/ask/question";
import { matchContacts, type Contact } from "@/lib/mail/contact-match";
import type { MailSummary } from "@/lib/mail/types";
import { cleanAddress } from "@/lib/people/link";

export const BAR_QUERY_MAX = 500;
export const BAR_SEARCH_MAX = 200;
export const BAR_SEARCH_MIN = 2;
export const BAR_PEOPLE = 3;
export const BAR_MESSAGES = 5;

export type BarIcon = "write" | "inbox" | "overview" | "people" | "person" | "message" | "search" | "ask";

export type BarItem = {
	id: string;
	icon: BarIcon;
	label: string;
	hint?: string;
	action: BarAction;
	alt?: { label: string; action: BarAction };
};

export type BarGroup = { heading: string; items: BarItem[] };

export type BarInput = {
	account: string;
	self: string;
	query: string;
	contacts: readonly Contact[];
	messages: readonly MailSummary[];
};

export function searchable(query: string): boolean {
	const text = query.trim();
	return text.length >= BAR_SEARCH_MIN && text.length <= BAR_SEARCH_MAX;
}

function person(account: string, address: string, name?: string): BarItem {
	const shown = name?.trim() || address;
	return {
		id: `person:${address}`,
		icon: "person",
		label: shown,
		hint: shown === address ? "Person page" : address,
		action: { kind: "person", account, address },
		alt: { label: `Write to ${shown}`, action: { kind: "compose", account, to: address } },
	};
}

export function barGroups({ account, self, query, contacts, messages }: BarInput): BarGroup[] {
	const text = query.trim().replace(/\s+/g, " ").slice(0, BAR_QUERY_MAX);
	if (!text) {
		return [
			{
				heading: "Start",
				items: [
					{ id: "compose", icon: "write", label: "Write a new email", action: { kind: "compose", account } },
					{ id: "page:mail", icon: "inbox", label: "Open the Inbox", action: { kind: "page", account, page: "mail" } },
					{ id: "page:overview", icon: "overview", label: "Open Overview", action: { kind: "page", account, page: "overview" } },
					{ id: "page:people", icon: "people", label: "Open People", action: { kind: "page", account, page: "people" } },
				],
			},
		];
	}

	const groups: BarGroup[] = [];
	const typed = cleanAddress(text);
	const people: BarItem[] = [];
	if (typed) {
		people.push({ id: `compose:${typed}`, icon: "write", label: `Write to ${typed}`, action: { kind: "compose", account, to: typed } });
		people.push(person(account, typed));
	}
	const known = matchContacts([...contacts], text, new Set([self.toLowerCase(), ...(typed ? [typed] : [])]), BAR_PEOPLE);
	for (const contact of known) {
		const address = cleanAddress(contact.address);
		if (address) people.push(person(account, address, contact.name));
	}
	if (people.length) groups.push({ heading: "People", items: people });

	const found = searchable(text)
		? messages.slice(0, BAR_MESSAGES).map(
				(message): BarItem => ({
					id: `message:${message.folder}:${message.uid}`,
					icon: "message",
					label: message.subject.trim() || "(no subject)",
					hint: message.from.name?.trim() || message.from.address,
					action: { kind: "message", account, folder: message.folder, uid: message.uid },
				}),
			)
		: [];
	if (found.length) groups.push({ heading: "In the Inbox", items: found });

	const ask: BarItem = { id: "ask", icon: "ask", label: `Ask your inbox: ${text}`, action: { kind: "ask", account, question: text } };
	const search: BarItem | null = searchable(text)
		? { id: "search", icon: "search", label: `Search the Inbox for “${text}”`, action: { kind: "search", account, query: text } }
		: null;
	const question = looksLikeQuestion(text);
	const more = [search, question ? null : ask].filter((item): item is BarItem => item !== null);
	return [...(question ? [{ heading: "Ask", items: [ask] }] : []), ...groups, ...(more.length ? [{ heading: "More", items: more }] : [])];
}

export type BarHits = { term: string; messages: readonly MailSummary[] };

export function hitsFor(query: string, found: BarHits | undefined): readonly MailSummary[] {
	if (!found) return [];
	const text = query.trim().toLowerCase();
	const term = found.term.trim().toLowerCase();
	return term && text.startsWith(term) ? found.messages : [];
}

export function flatItems(groups: readonly BarGroup[]): BarItem[] {
	return groups.flatMap((group) => group.items);
}
