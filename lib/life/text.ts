import { orderCode, parseMoment, trackingCode } from "./markup";
import { LIFE_LIMITS, type BillFact, type LifeAmount, type LifeFact, type PackageFact, type PackageStatus } from "./types";

const ENTITY = /&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi;
const NAMED: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	pound: "£",
	euro: "€",
	dollar: "$",
	num: "#",
	colon: ":",
};
const SKIPPED = /^(script|style|head|title)\b/i;

function entity(whole: string, body: string): string {
	const key = body.toLowerCase();
	if (key.startsWith("#")) {
		const point = key.startsWith("#x") ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
		if (!Number.isInteger(point) || point < 32 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return " ";
		return String.fromCodePoint(point);
	}
	return Object.hasOwn(NAMED, key) ? NAMED[key]! : whole;
}

export function plainFromHtml(html: string, max: number = LIFE_LIMITS.text * 2): string {
	const source = html.length > LIFE_LIMITS.html ? html.slice(0, LIFE_LIMITS.html) : html;
	const parts: string[] = [];
	let size = 0;
	let at = 0;
	const push = (text: string) => {
		parts.push(text);
		size += text.length;
	};
	while (at < source.length && size < max) {
		const lt = source.indexOf("<", at);
		if (lt === -1) {
			push(source.slice(at));
			break;
		}
		push(source.slice(at, lt));
		if (source.startsWith("<!--", lt)) {
			const end = source.indexOf("-->", lt + 4);
			if (end === -1) break;
			at = end + 3;
			continue;
		}
		const gt = source.indexOf(">", lt);
		if (gt === -1) break;
		const skipped = SKIPPED.exec(source.slice(lt + 1, lt + 12));
		if (!skipped) {
			push(" ");
			at = gt + 1;
			continue;
		}
		const closer = new RegExp(`</${skipped[1]}`, "gi");
		closer.lastIndex = gt;
		const close = closer.exec(source);
		if (!close) break;
		const closeEnd = source.indexOf(">", close.index);
		if (closeEnd === -1) break;
		push(" ");
		at = closeEnd + 1;
	}
	return parts.join("").slice(0, max).replace(ENTITY, entity);
}

function flat(text: string, max: number): string {
	return text
		.slice(0, max * 2)
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, max);
}

const NO_DELIVERY =
	/\b(?:not|never|unable|cannot|can'?t|couldn'?t|could not|undeliver\w{0,6}|fail\w{0,6}|miss\w{0,4}|attempt\w{0,4}|problem|issue|delay\w{0,3}|held|hold|action|confirm your|verify|suspend\w{0,3})\b/i;
const OUT = /\bout for delivery\b/i;
const DELIVERED = /\bdelivered\b/i;
const SHIPPED = /\b(?:shipped|dispatched)\b|\bon (?:its|the|their) way\b/i;
const TRACKING = /\btracking(?: (?:number|no\.?|code|id))? ?(?:is|[:#]) ?([A-Z0-9]{8,34})\b/gi;
const ORDER = /\border(?: (?:number|no\.?|id))? ?(?:is |[:#] ?)#?([A-Z0-9][A-Z0-9-]{2,23})\b/gi;

export function packageStatus(subject: string): PackageStatus | undefined {
	if (NO_DELIVERY.test(subject)) return undefined;
	if (OUT.test(subject)) return "out";
	if (DELIVERED.test(subject)) return "delivered";
	if (SHIPPED.test(subject)) return "shipped";
	return undefined;
}

function only<T>(pattern: RegExp, text: string, pick: (match: RegExpExecArray) => T | undefined): T | undefined {
	const seen = new Map<string, T>();
	pattern.lastIndex = 0;
	for (let n = 0; n < 12; n++) {
		const match = pattern.exec(text);
		if (!match) break;
		const value = pick(match);
		if (value !== undefined) seen.set(JSON.stringify(value), value);
	}
	pattern.lastIndex = 0;
	if (seen.size !== 1) return undefined;
	return seen.values().next().value;
}

function readPackage(subject: string, text: string): PackageFact | null {
	const status = packageStatus(subject);
	if (!status) return null;
	const all = `${subject} ${text}`;
	const tracking = only(TRACKING, all, (m) => trackingCode(m[1]));
	const order = only(ORDER, all, (m) => orderCode(m[1]));
	if (!tracking && !order) return null;
	const fact: PackageFact = { kind: "package", basis: "text", status };
	if (tracking) fact.tracking = tracking;
	if (order) fact.order = order;
	return fact;
}

const BILL_SUBJECT = /\b(?:invoice|bill|statement|payment (?:is )?due|amount due|balance due)\b/i;
const PAID = /\b(?:paid|payment received|payment confirmation|receipt|thank you for your payment|refund\w{0,3})\b/i;
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTHS =
	"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DUE = new RegExp(
	`\\b(?:payment due date|due date|payment due|due on|due by|pay by|payable by|due) ?(?:is|on|by|:)? ?(?:(\\d{4})-(\\d{2})-(\\d{2})\\b|(\\d{1,2})(?:st|nd|rd|th)? (${MONTHS})\\.?,? (\\d{4})\\b|(${MONTHS})\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})\\b)`,
	"gi",
);
const NUMBER = "(\\d{1,3}(?:,\\d{3}){1,3}|\\d{1,9})(\\.\\d{2})?";
const AMOUNT = new RegExp(
	`\\b(?:total amount due|amount due|total due|balance due|amount payable) ?(?:is|of|:)? ?(?:([$€£]) ?${NUMBER}(?![\\d,]|\\.\\d)|${NUMBER} ?([A-Za-z]{3})\\b|([A-Za-z]{3}) ?${NUMBER}(?![\\d,]|\\.\\d))`,
	"gi",
);

function monthNumber(name: string): string | undefined {
	const index = MONTH_NAMES.indexOf(name.slice(0, 3).toLowerCase());
	return index === -1 ? undefined : String(index + 1).padStart(2, "0");
}

function dueDate(match: RegExpExecArray): string | undefined {
	const [, isoY, isoM, isoD, dayFirst, monthAfter, yearA, monthFirst, dayAfter, yearB] = match;
	if (isoY && isoM && isoD) return parseMoment(`${isoY}-${isoM}-${isoD}`)?.date;
	const day = dayFirst ?? dayAfter;
	const month = monthNumber(monthAfter ?? monthFirst ?? "");
	const year = yearA ?? yearB;
	if (!day || !month || !year) return undefined;
	return parseMoment(`${year}-${month}-${day.padStart(2, "0")}`)?.date;
}

function amount(match: RegExpExecArray): LifeAmount | undefined {
	const [, symbol, symbolWhole, symbolCents, beforeWhole, beforeCents, codeAfter, codeBefore, afterWhole, afterCents] = match;
	const money = (whole: string | undefined, cents: string | undefined) =>
		whole ? `${whole.replaceAll(",", "")}${cents ?? ""}` : undefined;
	if (symbol) {
		const value = money(symbolWhole, symbolCents);
		return value ? { value, currency: symbol } : undefined;
	}
	const currency = codeAfter ?? codeBefore;
	const value = codeAfter ? money(beforeWhole, beforeCents) : money(afterWhole, afterCents);
	if (!currency || !value || currency !== currency.toUpperCase()) return undefined;
	return { value, currency };
}

function readBill(subject: string, text: string): BillFact | null {
	if (!BILL_SUBJECT.test(subject) || PAID.test(subject)) return null;
	const due = only(DUE, text, dueDate);
	if (!due) return null;
	const fact: BillFact = { kind: "bill", basis: "text", due: { date: due } };
	const owed = only(AMOUNT, text, amount);
	if (owed) fact.amount = owed;
	return fact;
}

export function readText(subject: string, body: string): LifeFact[] {
	const title = flat(subject, 300);
	const text = flat(body, LIFE_LIMITS.text);
	const facts: LifeFact[] = [];
	const parcel = readPackage(title, text);
	if (parcel) facts.push(parcel);
	const bill = readBill(title, text);
	if (bill) facts.push(bill);
	return facts;
}
