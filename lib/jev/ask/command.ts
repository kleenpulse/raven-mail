import type { AskActionKind } from "@/lib/jev/ask/types";

export type Command = { kind: AskActionKind; rest: string };
export type Reading = { kind: AskActionKind | null; text: string; olderThanDays?: number; excludes?: true };

const POLITE =
	/^(?:(?:please|pls|kindly|can you|could you|would you|will you|go ahead and|jev|kage|subq|raven|hey|ok|okay)[\s,]+)+/i;

const OBJECT =
	/^(?:all|every|everything|each|any|anything|both|the|my|these|those|this|that|unread|read|old|older|mail|mails|e-?mails?|messages?|threads?|conversations?|newsletters?|promotions?|promos?|receipts?|invoices?|notifications?|alerts?|updates?|subscriptions?|digests?|attachments?|files?|invites?|invitations?)\b/i;

const VERBS: [RegExp, AskActionKind][] = [
	[/^archive\s+/i, "archive"],
	[/^(?:trash|delete|bin|get rid of|throw away|throw out)\s+/i, "trash"],
	[/^(?:star|flag)\s+/i, "star"],
];

const MARK_READ = /^mark\s+(?:(?!as\s+read$)(.*?)\s+)?(?:as\s+)?read$/i;
const MARK_READ_FIRST = /^mark\s+(?:as\s+)?read\s+(.+)$/i;

const NOT_READ = /(?:^|\s)(?:as\s+)?(?:not|un)$/i;

const EXCLUDES =
	/\b(?:except|excluding|exclude|but|other than|apart from|aside from|besides|without|unless|not|never|neither|nor|minus|save for|leave out|leaving out|skip|skipping|keep|keeping)\b|n['’]t\b|\bnon(?:-|\s)|\bno\b(?![-.@\w])/i;

const NOT_MAIL =
	/^(?:(?:all|every|each|any|both|of|the|my|these|those|this|that)\s+)*(?:accounts?|drafts?|rules?|folders?|labels?|signatures?|passwords?|mailbox(?:es)?)$/i;
const AS_SOMETHING = /\bas\s+(?:spam|junk|phishing|important|unread|urgent|done|read)\b/i;
const ONE_OPEN = /^(?:this|that|it)(?:\s+(?:one|mail|e-?mail|message|thread|conversation))?$/i;

const QUANTIFIERS = /^(?:(?:all|every|everything|each|any|anything|both|of|the|my|these|those|this|that)\b\s*)+/i;

const COUNT_WORDS: Record<string, number> = {
	a: 1,
	an: 1,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
};
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30 };
const COUNT = `(\\d{1,3}|${Object.keys(COUNT_WORDS).join("|")})`;
const UNIT = "(day|week|month)s?";
const AGE = new RegExp(
	`\\b(?:(?:that|which)\\s+(?:is|are)\\s+|from\\s+)?(?:older than\\s+${COUNT}\\s+${UNIT}(?:\\s+old)?|(?:more than|over)\\s+${COUNT}\\s+${UNIT}\\s+(?:old|ago))(?![\\w-])`,
	"i",
);

export function parseCommand(question: string): Command | null {
	const trimmed = question.trim();
	const asked = /\?\s*$/.test(trimmed);
	const bare = trimmed.replace(/[.!?\s]+$/, "");
	const polite = POLITE.exec(bare)?.[0] ?? "";
	if (asked && !polite) return null;
	const body = bare.slice(polite.length);
	const marked = MARK_READ.exec(body) ?? MARK_READ_FIRST.exec(body);
	if (marked) {
		const rest = (marked[1] ?? "").trim();
		return NOT_READ.test(rest) || notMail(rest) ? null : { kind: "read", rest };
	}
	for (const [verb, kind] of VERBS) {
		const hit = verb.exec(body);
		if (!hit) continue;
		const rest = body.slice(hit[0].length).trim();
		if (!OBJECT.test(rest) || notMail(rest)) return null;
		return kind === "star" && AS_SOMETHING.test(rest) ? null : { kind, rest };
	}
	return null;
}

function notMail(rest: string): boolean {
	return NOT_MAIL.test(rest) || ONE_OPEN.test(rest);
}

export function excludes(rest: string): boolean {
	return EXCLUDES.test(rest);
}

export function splitAge(text: string): { text: string; olderThanDays?: number } {
	const hit = AGE.exec(text);
	if (!hit) return { text };
	const count = (hit[1] ?? hit[3] ?? "").toLowerCase();
	const unit = (hit[2] ?? hit[4] ?? "").toLowerCase();
	const n = /^\d/.test(count) ? Number(count) : (COUNT_WORDS[count] ?? 0);
	const days = n * (UNIT_DAYS[unit] ?? 0);
	if (days <= 0) return { text };
	const rest = `${text.slice(0, hit.index)} ${text.slice(hit.index + hit[0].length)}`.replace(/\s+/g, " ").trim();
	return { text: rest, olderThanDays: days };
}

export function readAsk(question: string): Reading {
	const command = parseCommand(question);
	const aged = splitAge(command ? command.rest : question.trim());
	if (!command) return { kind: null, ...aged };
	if (excludes(command.rest)) return { kind: command.kind, text: "", excludes: true };
	return {
		kind: command.kind,
		text: aged.text.replace(QUANTIFIERS, "").trim(),
		...(aged.olderThanDays ? { olderThanDays: aged.olderThanDays } : {}),
	};
}

const WORDS: Record<AskActionKind, [before: string, after: string, done: string]> = {
	archive: ["Archive", "", "Archived"],
	trash: ["Move", " to Trash", "Moved"],
	read: ["Mark", " as read", "Marked"],
	star: ["Star", "", "Starred"],
};

export function actionPhrase(kind: AskActionKind, what: string): string {
	const [before, after] = WORDS[kind];
	return `${before} ${what}${after}`;
}

export function actionDone(kind: AskActionKind, what: string): string {
	const [, after, done] = WORDS[kind];
	return `${done} ${what}${after}`;
}

export function actionVerb(kind: AskActionKind): string {
	const [before, after] = WORDS[kind];
	return `${before.toLowerCase()}${after}`;
}
