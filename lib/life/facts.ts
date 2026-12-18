import { readMarkup } from "./markup";
import { samePackage } from "./same";
import { plainFromHtml, readText } from "./text";
import { LIFE_LIMITS, type LifeFact } from "./types";

function attempt<T>(run: () => T, fallback: T): T {
	try {
		return run();
	} catch {
		return fallback;
	}
}

function sameThing(a: LifeFact, b: LifeFact): boolean {
	if (a.kind === "package" && b.kind === "package") return samePackage(a, b);
	if (a.kind === "flight" && b.kind === "flight") return a.flight === b.flight && a.departs.date === b.departs.date;
	return a.kind === "bill" && b.kind === "bill";
}

function union<T extends LifeFact>(a: T, b: T): T | null {
	const out: Record<string, unknown> = { ...a };
	for (const [key, value] of Object.entries(b)) {
		if (value === undefined) continue;
		if (out[key] === undefined) out[key] = value;
		else if (JSON.stringify(out[key]) !== JSON.stringify(value)) return null;
	}
	return out as T;
}

export function settle(facts: LifeFact[]): LifeFact[] {
	const slots: { fact: LifeFact; broken: boolean }[] = [];
	for (const fact of facts) {
		const slot = slots.find((s) => sameThing(s.fact, fact));
		if (!slot) {
			slots.push({ fact, broken: false });
			continue;
		}
		if (slot.broken) continue;
		const joined = union(slot.fact, fact);
		if (joined) slot.fact = joined;
		else slot.broken = true;
	}
	return slots
		.filter((s) => !s.broken)
		.map((s) => s.fact)
		.slice(0, LIFE_LIMITS.perMail);
}

export function factsFrom(mail: { subject: string; html?: string; text?: string }): LifeFact[] {
	const html = mail.html;
	const markup = html ? attempt(() => readMarkup(html), []) : [];
	const plain = mail.text || (html ? attempt(() => plainFromHtml(html), "") : "");
	const written = attempt(() => readText(mail.subject, plain), []);
	const fromMarkup = new Set(markup.map((f) => f.kind));
	return attempt(() => settle([...markup, ...written.filter((f) => !fromMarkup.has(f.kind))]), []);
}
