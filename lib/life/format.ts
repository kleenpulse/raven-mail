import { dayDiff } from "@/lib/insights/bins";
import type { LifeAmount, LifeBasis, LifeCard, LifeKind, PackageStatus } from "./types";

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const DAY_WITH_YEAR = new Intl.DateTimeFormat("en-GB", {
	weekday: "short",
	day: "numeric",
	month: "short",
	year: "numeric",
	timeZone: "UTC",
});

export function dayLabel(date: string, today: string): string {
	const format = date.slice(0, 4) === today.slice(0, 4) ? DAY : DAY_WITH_YEAR;
	return format.format(new Date(`${date}T00:00:00Z`)).replaceAll(",", "");
}

export function whenLabel(date: string, today: string): string {
	const days = dayDiff(today, date);
	if (days === 0) return "today";
	if (days === 1) return "tomorrow";
	if (days === -1) return "yesterday";
	return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

export function offsetLabel(offsetMin: number): string {
	if (offsetMin === 0) return "UTC";
	const size = Math.abs(offsetMin);
	const hours = String(Math.floor(size / 60)).padStart(2, "0");
	const minutes = String(size % 60).padStart(2, "0");
	return `UTC${offsetMin < 0 ? "-" : "+"}${hours}:${minutes}`;
}

export function amountLabel({ value, currency }: LifeAmount): string {
	const [whole = "", cents] = value.split(".");
	const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	const number = cents === undefined ? grouped : `${grouped}.${cents}`;
	return currency.length === 1 ? `${currency}${number}` : `${number} ${currency}`;
}

const STATUS: Record<PackageStatus, string> = {
	ordered: "Ordered",
	shipped: "On the way",
	out: "Out for delivery",
	delivered: "Delivered",
};

export const BASIS: Record<LifeBasis, { label: string; tip: string }> = {
	markup: { label: "Mail data", tip: "Read from the data the sender put inside this mail." },
	text: { label: "Mail text", tip: "Read from the words of this mail, where the mail labels them." },
};

export const KIND_NAME: Record<LifeKind, string> = { package: "Package", flight: "Flight", bill: "Bill" };

export type LifeView = {
	label: string;
	title: string;
	lines: string[];
	copy?: { label: string; value: string };
};

export function lifeView(card: LifeCard, today: string): LifeView {
	if (card.kind === "package") {
		const lines: string[] = [];
		if (card.arrives) lines.push(`Expected ${dayLabel(card.arrives.date, today)}, ${whenLabel(card.arrives.date, today)}`);
		if (card.tracking) lines.push(card.carrier ? `${card.carrier}, tracking ${card.tracking}` : `Tracking ${card.tracking}`);
		else if (card.carrier) lines.push(card.carrier);
		if (card.order && card.item) lines.push(`Order ${card.order}`);
		return {
			label: card.status ? STATUS[card.status] : "Package",
			title: card.item ?? (card.order ? `Order ${card.order}` : "Package"),
			lines,
			copy: card.tracking ? { label: "Copy tracking number", value: card.tracking } : undefined,
		};
	}
	if (card.kind === "flight") {
		const { date, time, offsetMin } = card.departs;
		const lines = [`Departs ${dayLabel(date, today)}${time ? ` at ${time}` : ""}, ${whenLabel(date, today)}`];
		if (time) lines.push(offsetMin === undefined ? "Time as the mail gives it, zone not stated" : `Time as the mail gives it, ${offsetLabel(offsetMin)}`);
		if (card.confirmation) lines.push(`Confirmation ${card.confirmation}`);
		const route = card.from && card.to ? `${card.from} to ${card.to}` : undefined;
		return {
			label: "Flight",
			title: [card.flight, route].filter(Boolean).join(", ") || "Flight",
			lines,
			copy: card.confirmation ? { label: "Copy confirmation code", value: card.confirmation } : undefined,
		};
	}
	const late = dayDiff(card.due.date, today) > 0;
	return {
		label:
			card.basis === "text"
				? `Mail says a bill ${late ? "was" : "is"} due`
				: late
					? "Bill, was due"
					: "Bill due",
		title: card.amount ? amountLabel(card.amount) : "Bill",
		lines: [`${late ? "Was due" : "Due"} ${dayLabel(card.due.date, today)}, ${whenLabel(card.due.date, today)}`],
	};
}
