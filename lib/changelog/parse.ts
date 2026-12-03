/** Keep-a-changelog parser — feeds the What's New card and changelog browser.
 * Pure, zero imports: client components import types + releaseFor from here;
 * the fs read lives in ./data (server-only). */

export type ChangeCategory =
	| "added"
	| "changed"
	| "fixed"
	| "removed"
	| "deprecated"
	| "security";

export interface ChangelogEntry {
	category: ChangeCategory;
	text: string;
	items?: string[];
}

export interface ChangelogRelease {
	version: string;
	/** `YYYY-MM-DD` from the heading, or null when the heading has no date. */
	date: string | null;
	entries: ChangelogEntry[];
}

const RELEASE_RE = /^##\s+\[(\d+\.\d+\.\d+)\](?:\s*-\s*(\S+))?\s*$/;
const CATEGORY_RE = /^###\s+(\w+)\s*$/;
const ENTRY_RE = /^-\s+(.*)$/;
const ITEM_RE = /^\s+-\s+(.*)$/;

const CATEGORIES: readonly ChangeCategory[] = [
	"added",
	"changed",
	"fixed",
	"removed",
	"deprecated",
	"security",
];

/** Released versions only (Unreleased is skipped); file order = newest first. */
export function parseChangelog(raw: string): ChangelogRelease[] {
	const releases: ChangelogRelease[] = [];
	let current: ChangelogRelease | null = null;
	let category: ChangeCategory = "changed";

	for (const line of raw.split(/\r?\n/)) {
		const release = RELEASE_RE.exec(line);
		if (release) {
			current = { version: release[1], date: release[2] ?? null, entries: [] };
			category = "changed";
			releases.push(current);
			continue;
		}
		if (/^##\s/.test(line)) {
			// Non-version section heading (e.g. "## [Unreleased]") ends any release.
			current = null;
			continue;
		}
		if (!current) continue;

		const cat = CATEGORY_RE.exec(line);
		if (cat) {
			const c = cat[1].toLowerCase() as ChangeCategory;
			category = CATEGORIES.includes(c) ? c : "changed";
			continue;
		}
		const entry = ENTRY_RE.exec(line);
		if (entry) {
			current.entries.push({ category, text: entry[1].trim() });
			continue;
		}
		const last = current.entries.at(-1);
		if (!last) continue;
		const item = ITEM_RE.exec(line);
		if (item) {
			(last.items ??= []).push(item[1].trim());
			continue;
		}
		// Continuation line of the previous entry (indented prose).
		const cont = line.trim();
		if (!cont) continue;
		const indent = line.length - line.trimStart().length;
		if (last.items && indent >= 4) last.items[last.items.length - 1] += ` ${cont}`;
		else last.text = `${last.text} ${cont}`;
	}
	return releases;
}

export type InlinePart = { kind: "text" | "strong" | "code"; text: string };

export function inlineParts(text: string): InlinePart[] {
	const parts: InlinePart[] = [];
	const push = (kind: InlinePart["kind"], value: string) => {
		const prev = parts.at(-1);
		if (kind === "text" && prev?.kind === "text") prev.text += value;
		else if (value) parts.push({ kind, text: value });
	};
	let rest = text;
	while (rest) {
		const match = /\*\*(\S(?:[^*]*?\S)?)\*\*|`([^`]+)`/.exec(rest);
		if (!match) {
			push("text", rest);
			break;
		}
		push("text", rest.slice(0, match.index));
		if (match[1] !== undefined) push("strong", match[1]);
		else push("code", match[2]);
		rest = rest.slice(match.index + match[0].length);
	}
	return parts;
}

export function releaseFor(
	releases: ChangelogRelease[],
	version: string,
): ChangelogRelease | undefined {
	return releases.find((r) => r.version === version);
}
