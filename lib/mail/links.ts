export type ExtractedLink = {
	url: string;
	label: string | null;
	host: string;
	path: string;
	insecure: boolean;
};

const MAX_LINKS = 200;
const MAX_LABEL_LENGTH = 120;

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	rsquo: "\u2019",
	lsquo: "\u2018",
	rdquo: "\u201D",
	ldquo: "\u201C",
	mdash: "\u2014",
	ndash: "\u2013",
	hellip: "\u2026",
};

const ENTITY_RE = /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi;
const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g;
const HTML_NOISE_RE = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi;
const BLOCK_TAG_RE = /<\/?(?:br|p|div|tr|td|th|li|ul|ol|table|section|article|header|footer|h[1-6]|hr)\b[^>]*>/gi;
const ANY_TAG_RE = /<[^>]+>/g;
const ANCHOR_RE = /<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi;
const IMG_RE = /<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const BARE_URL_RE = /\bhttps?:\/\/[^\s<>"'`\u0000-\u001F\u007F]+/gi;
const TRAILING_PUNCT_RE = /[.,;:!?'"\u2019\u201D\u3002]$/;

export function decodeHtmlEntities(input: string): string {
	return input.replace(ENTITY_RE, (full, body: string) => {
		if (body[0] === "#") {
			const isHex = body[1] === "x" || body[1] === "X";
			const code = Number.parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
			if (Number.isNaN(code) || code <= 0 || code > 0x10ffff) return full;
			try {
				return String.fromCodePoint(code);
			} catch {
				return full;
			}
		}
		return NAMED_ENTITIES[body.toLowerCase()] ?? full;
	});
}

function readAttr(attrs: string, name: string): string | null {
	const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "i");
	const match = re.exec(attrs);
	if (!match) return null;
	const value = match[1] ?? match[2] ?? match[3] ?? "";
	return decodeHtmlEntities(value).trim();
}

function tidyLabel(raw: string): string {
	const cleaned = raw.replace(ZERO_WIDTH_RE, "").replace(/\s+/g, " ").trim();
	if (cleaned.length <= MAX_LABEL_LENGTH) return cleaned;
	return `${cleaned.slice(0, MAX_LABEL_LENGTH - 1).trimEnd()}\u2026`;
}

function innerText(html: string): string {
	const text = html.replace(BLOCK_TAG_RE, " ").replace(ANY_TAG_RE, "");
	return tidyLabel(decodeHtmlEntities(text));
}

function innerImageAlt(innerHtml: string): string | null {
	for (const match of innerHtml.matchAll(IMG_RE)) {
		const alt = readAttr(match[1] ?? "", "alt");
		if (alt) return alt;
	}
	return null;
}

function normalizeComparable(value: string): string {
	return value
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, "")
		.replace(/^www\./, "")
		.replace(/\/+$/, "");
}

function normalizeLabel(candidate: string | null, url: string, host: string): string | null {
	if (!candidate) return null;
	const cleaned = tidyLabel(candidate);
	if (!cleaned) return null;
	if (/^https?:\/\//i.test(cleaned)) return null;
	const comparable = normalizeComparable(cleaned);
	if (comparable === normalizeComparable(url) || comparable === host.toLowerCase()) return null;
	return cleaned;
}

function countChar(text: string, ch: string): number {
	let n = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === ch) n++;
	}
	return n;
}

function trimBareUrl(raw: string): string {
	let url = raw;
	while (url.length > 0) {
		if (TRAILING_PUNCT_RE.test(url)) {
			url = url.slice(0, -1);
			continue;
		}
		const last = url[url.length - 1];
		if (last === ")" && countChar(url, ")") > countChar(url, "(")) {
			url = url.slice(0, -1);
			continue;
		}
		if (last === "]" && countChar(url, "]") > countChar(url, "[")) {
			url = url.slice(0, -1);
			continue;
		}
		if (last === "}" && countChar(url, "}") > countChar(url, "{")) {
			url = url.slice(0, -1);
			continue;
		}
		break;
	}
	return url;
}

function parseWebUrl(raw: string): Omit<ExtractedLink, "label"> | null {
	const trimmed = raw.replace(ZERO_WIDTH_RE, "").trim();
	if (!/^https?:\/\//i.test(trimmed)) return null;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
	if (!parsed.hostname) return null;
	const bareHost = parsed.hostname.replace(/^www\./i, "");
	const host = parsed.port ? `${bareHost}:${parsed.port}` : bareHost;
	const tail = `${parsed.pathname}${parsed.search}${parsed.hash}`;
	return {
		url: parsed.href,
		host,
		path: tail === "/" ? "" : tail,
		insecure: parsed.protocol === "http:",
	};
}

export function extractMailLinks(source: { html?: string; text?: string }): ExtractedLink[] {
	const out: ExtractedLink[] = [];
	const byUrl = new Map<string, number>();

	function push(rawUrl: string, rawLabel: string | null) {
		const parsed = parseWebUrl(rawUrl);
		if (!parsed) return;
		const label = normalizeLabel(rawLabel, parsed.url, parsed.host);
		const existing = byUrl.get(parsed.url);
		if (existing !== undefined) {
			if (!out[existing]!.label && label) out[existing] = { ...out[existing]!, label };
			return;
		}
		if (out.length >= MAX_LINKS) return;
		byUrl.set(parsed.url, out.length);
		out.push({ ...parsed, label });
	}

	function pushBareUrls(text: string) {
		for (const match of text.matchAll(BARE_URL_RE)) {
			push(trimBareUrl(match[0]), null);
		}
	}

	function pushBareUrlsInHtml(fragment: string) {
		pushBareUrls(decodeHtmlEntities(fragment.replace(BLOCK_TAG_RE, " ").replace(ANY_TAG_RE, " ")));
	}

	const html = source.html?.trim() ?? "";
	if (html) {
		const cleaned = html.replace(HTML_NOISE_RE, " ");
		let afterPreviousAnchor = 0;
		for (const match of cleaned.matchAll(ANCHOR_RE)) {
			pushBareUrlsInHtml(cleaned.slice(afterPreviousAnchor, match.index));
			afterPreviousAnchor = match.index + match[0].length;
			const attrs = match[1] ?? "";
			const inner = match[2] ?? "";
			const href = readAttr(attrs, "href");
			if (!href) continue;
			const label = innerText(inner) || readAttr(attrs, "aria-label") || readAttr(attrs, "title") || innerImageAlt(inner);
			push(href, label);
		}
		pushBareUrlsInHtml(cleaned.slice(afterPreviousAnchor));
		return out;
	}

	pushBareUrls(source.text ?? "");
	return out;
}

export function filterMailLinks(links: readonly ExtractedLink[], query: string): ExtractedLink[] {
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return [...links];
	return links.filter((link) => {
		const hay = `${link.label ?? ""} ${link.url}`.toLowerCase();
		return terms.every((term) => hay.includes(term));
	});
}
