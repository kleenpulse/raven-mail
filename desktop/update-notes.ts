import type { UpdateNotes } from "./bridge";

const MAX_HEADLINES = 3;
const MAX_CHARS = 90;
const MAX_INPUT = 50_000;

const ENTITIES: Record<string, string> = { quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", amp: "&" };

function decode(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
		if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
		const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
		return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});
}

function plain(html: string): string {
	return decode(html.replace(/<[^>]*>/g, " "))
		.replace(/\s+/g, " ")
		.trim();
}

function headline(html: string): string {
	const text = plain(html);
	const sentence = /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
	if (sentence.length <= MAX_CHARS) return sentence;
	const cut = sentence.slice(0, MAX_CHARS - 1);
	const space = cut.lastIndexOf(" ");
	return `${(space > MAX_CHARS / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

function fromHtml(html: string): UpdateNotes | undefined {
	const headlines: string[] = [];
	let fixes = 0;
	let section = "";
	let headingStart = -1;
	let depth = 0;
	let itemStart = -1;
	const finishItem = (end: number) => {
		if (itemStart < 0) return;
		const text = headline(html.slice(itemStart, end));
		itemStart = -1;
		if (!text) return;
		if (/fix/i.test(section)) fixes += 1;
		else headlines.push(text);
	};
	for (const tag of html.matchAll(/<(\/?)(h[1-6]|ul|ol|li)\b[^>]*>/gi)) {
		const closing = tag[1] === "/";
		const name = tag[2].toLowerCase();
		const at = tag.index;
		if (name[0] === "h") {
			if (!closing) headingStart = at + tag[0].length;
			else if (headingStart >= 0) {
				section = plain(html.slice(headingStart, at));
				headingStart = -1;
			}
		} else if (name === "ul" || name === "ol") {
			if (!closing && depth === 1) finishItem(at);
			depth = Math.max(0, depth + (closing ? -1 : 1));
		} else if (depth === 1) {
			if (closing) finishItem(at);
			else {
				finishItem(at);
				itemStart = at + tag[0].length;
			}
		}
	}
	if (headlines.length === 0 && fixes === 0) return undefined;
	return { headlines: headlines.slice(0, MAX_HEADLINES), more: Math.max(0, headlines.length - MAX_HEADLINES), fixes };
}

export function updateNotes(releaseNotes: unknown): UpdateNotes | undefined {
	if (typeof releaseNotes === "string") return fromHtml(releaseNotes.slice(0, MAX_INPUT));
	if (Array.isArray(releaseNotes)) {
		const note = (releaseNotes[0] as { note?: unknown } | undefined)?.note;
		return typeof note === "string" ? fromHtml(note.slice(0, MAX_INPUT)) : undefined;
	}
	return undefined;
}
