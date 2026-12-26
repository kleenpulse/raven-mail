import { isSharedDomain, senderDomain } from "@/lib/blocks/match";
import type { EnvelopeRow } from "@/lib/insights/types";

const lc = (s: string) => s.trim().toLowerCase();

export function isTeammate(address: string, self: readonly string[]): boolean {
	const domain = senderDomain(address);
	if (!domain.includes(".") || isSharedDomain(domain)) return false;
	return !self.some((s) => lc(s) === lc(address)) && self.some((s) => senderDomain(s) === domain);
}

const isOutsider = (address: string, self: readonly string[]) =>
	!isTeammate(address, self) && !self.some((s) => lc(s) === lc(address));

export function isTeamReply(row: EnvelopeRow, self: readonly string[]): boolean {
	return (
		row.folder === "inbox" &&
		Boolean(row.inReplyTo || row.references.length) &&
		isTeammate(row.from.address, self) &&
		row.to.some((a) => isOutsider(a.address, self))
	);
}

const QUOTE_START = /\bOn .{4,200}? wrote:|-{2,}\s*Original Message|\bFrom:\s.{1,200}?\bSent:\s/;

function asksSomething(preview: string): boolean {
	const quote = QUOTE_START.exec(preview);
	const own = quote ? preview.slice(0, quote.index) : preview;
	return /\?(?=$|[\s"'”’)!?])/.test(own);
}

export function answeredByTeammate(last: EnvelopeRow, thread: readonly EnvelopeRow[], self: readonly string[]): boolean {
	if (!isTeamReply(last, self) || !last.preview || asksSomething(last.preview)) return false;
	const to = new Set(last.to.map((a) => lc(a.address)));
	return thread.some(
		(r) => r.folder === "inbox" && r.date <= last.date && isOutsider(r.from.address, self) && to.has(lc(r.from.address)),
	);
}
