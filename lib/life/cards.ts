import { dayDiff, makeLocalizer } from "@/lib/insights/bins";
import type { EnvelopeRow } from "@/lib/insights/types";
import { samePackage } from "./same";
import { LIFE_LIMITS, LIFE_WINDOWS, type LifeCard, type LifeFact, type LifeMail, type LifeMoment } from "./types";

const DAY = 86_400_000;

export function lifeMail(row: EnvelopeRow): LifeMail {
	return {
		folder: row.path,
		uid: String(row.uid),
		messageId: row.messageId,
		subject: row.subject,
		from: { name: row.from.name?.trim() || row.from.address, address: row.from.address },
		date: new Date(row.date).toISOString(),
	};
}

export function toCards(mail: LifeMail, facts: readonly LifeFact[]): LifeCard[] {
	return facts.map((fact, n) => ({ ...fact, id: `${mail.folder}:${mail.uid}:${n}`, mail }));
}

function host(address: string): string {
	return address.slice(address.lastIndexOf("@") + 1).toLowerCase();
}

function linked(a: LifeCard, b: LifeCard): boolean {
	if (host(a.mail.from.address) !== host(b.mail.from.address)) return false;
	if (a.kind === "package" && b.kind === "package") return samePackage(a, b);
	if (a.kind === "flight" && b.kind === "flight") {
		if (a.flight !== b.flight) return false;
		if (a.confirmation && a.confirmation === b.confirmation) return true;
		return a.departs.date === b.departs.date && a.from === b.from && a.to === b.to;
	}
	if (a.kind === "bill" && b.kind === "bill") {
		if (a.due.date !== b.due.date) return false;
		return !a.amount || !b.amount || (a.amount.value === b.amount.value && a.amount.currency === b.amount.currency);
	}
	return false;
}

function newest(older: LifeCard, newer: LifeCard): LifeCard {
	if (older.kind !== "package" || newer.kind !== "package") return newer;
	return {
		...newer,
		status: newer.status ?? older.status,
		tracking: newer.tracking ?? older.tracking,
		order: newer.order ?? older.order,
		carrier: newer.carrier ?? older.carrier,
		item: newer.item ?? older.item,
		arrives: newer.arrives ?? older.arrives,
	};
}

export function mergeCards(cards: readonly LifeCard[]): LifeCard[] {
	const byAge = [...cards].sort((a, b) => Date.parse(a.mail.date) - Date.parse(b.mail.date));
	const out: LifeCard[] = [];
	for (const card of byAge) {
		const at = out.findIndex((kept) => linked(kept, card));
		if (at === -1) out.push(card);
		else out[at] = newest(out[at]!, card);
	}
	return out;
}

export function momentMs(moment: LifeMoment): number | undefined {
	if (!moment.time || moment.offsetMin === undefined) return undefined;
	const wall = Date.parse(`${moment.date}T${moment.time}:00Z`);
	return Number.isNaN(wall) ? undefined : wall - moment.offsetMin * 60_000;
}

function dateMs(date: string): number {
	return Date.parse(`${date}T00:00:00Z`);
}

export function isCurrent(card: LifeCard, now: number, today: string): boolean {
	if (card.kind === "flight") {
		const at = momentMs(card.departs);
		return at === undefined ? dayDiff(today, card.departs.date) >= 0 : at >= now;
	}
	if (card.kind === "bill") return dayDiff(card.due.date, today) <= LIFE_WINDOWS.billPastDays;
	const age = now - Date.parse(card.mail.date);
	if (card.status === "delivered") return age <= LIFE_WINDOWS.deliveredDays * DAY;
	if (age <= LIFE_WINDOWS.packageDays * DAY) return true;
	return card.arrives !== undefined && dayDiff(today, card.arrives.date) >= 0;
}

function matters(card: LifeCard, now: number): number {
	if (card.kind === "flight") return momentMs(card.departs) ?? dateMs(card.departs.date);
	if (card.kind === "bill") return dateMs(card.due.date);
	if (card.status === "out") return now - DAY;
	if (card.status === "delivered" || !card.arrives) return Number.MAX_SAFE_INTEGER;
	return dateMs(card.arrives.date);
}

export function currentCards(cards: readonly LifeCard[], now: number, tz: string): LifeCard[] {
	const today = makeLocalizer(tz)(now).dateKey;
	return cards
		.filter((card) => isCurrent(card, now, today))
		.sort((a, b) => matters(a, now) - matters(b, now) || Date.parse(b.mail.date) - Date.parse(a.mail.date))
		.slice(0, LIFE_LIMITS.cards);
}

export function hideKey(card: LifeCard): string {
	const sender = host(card.mail.from.address);
	if (card.kind === "package") return `package:${sender}:${card.tracking ?? card.order ?? card.id}`;
	if (card.kind === "flight") return `flight:${sender}:${card.flight ?? ""}:${card.departs.date}:${card.departs.time ?? ""}`;
	return `bill:${sender}:${card.due.date}:${card.amount?.value ?? ""}`;
}
