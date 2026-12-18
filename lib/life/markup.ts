import {
	LIFE_LIMITS,
	type BillFact,
	type FlightFact,
	type LifeAmount,
	type LifeFact,
	type LifeMoment,
	type PackageFact,
	type PackageStatus,
} from "./types";

type Json = Record<string, unknown>;

const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g;
const MOMENT = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const TRACKING = /^[A-Z0-9](?:[A-Z0-9 -]{4,38})[A-Z0-9]$/;
const ORDER = /^[A-Z0-9][A-Z0-9-]{1,30}$/;
const CONFIRMATION = /^[A-Z0-9-]{4,20}$/;
const AIRLINE = /^[A-Z0-9]{2}$/;
const AIRPORT = /^[A-Z]{3}$/;
const FLIGHT_NUMBER = /^\d{1,4}[A-Z]?$/;
const FLIGHT_CODE = /^([A-Z0-9]{2}) ?(\d{1,4}[A-Z]?)$/;
const MONEY = /^\d{1,9}(?:\.\d{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;
const LD_TYPE = /\btype\s{0,8}=\s{0,8}["']?application\/ld\+json/i;
const MAX_TAG = 400;
const LINKISH = /:\/\/|www\.|[@\\/<>]|[\p{L}\p{N}][.\u3002\uff61\u2024][\p{L}]{2,}/iu;
const LONG_NUMBER = /\d{7,}/;
const CARRIER = /^[\p{L}\p{N}][\p{L}\p{N} &'.-]*$/u;

function record(value: unknown): Json | null {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

function field(node: Json | null, key: string): unknown {
	return node && Object.hasOwn(node, key) ? node[key] : undefined;
}

function first(value: unknown): unknown {
	return Array.isArray(value) ? value[0] : value;
}

export function cleanText(value: unknown, max: number): string | undefined {
	const raw = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
	if (typeof raw !== "string" || raw.length > max * 8) return undefined;
	const text = raw.replace(UNSEEN, " ").replace(/\s+/g, " ").trim();
	if (!text) return undefined;
	return text.length > max ? text.slice(0, max).trimEnd() : text;
}

export function plainName(value: unknown, max: number, shape?: RegExp): string | undefined {
	const node = record(value);
	const raw = node ? field(node, "name") : value;
	const text = cleanText(typeof raw === "string" ? raw.slice(0, max * 8 + 1).normalize("NFKC") : raw, max);
	if (!text || LINKISH.test(text)) return undefined;
	if (LONG_NUMBER.test(text.replace(/[\s().+-]/g, ""))) return undefined;
	if (shape && !shape.test(text)) return undefined;
	return text;
}

function code(value: unknown, pattern: RegExp, needsDigit = false): string | undefined {
	const text = cleanText(value, 40)?.toUpperCase();
	if (!text || !pattern.test(text)) return undefined;
	if (needsDigit && !/\d/.test(text)) return undefined;
	return text;
}

export function trackingCode(value: unknown): string | undefined {
	return code(value, TRACKING, true);
}

export function orderCode(value: unknown): string | undefined {
	const text = cleanText(value, 40);
	return code(text?.replace(/^#\s?/, ""), ORDER, true);
}

export function parseMoment(value: unknown): LifeMoment | undefined {
	if (typeof value !== "string" || value.length > 40) return undefined;
	const match = MOMENT.exec(value.trim());
	if (!match) return undefined;
	const [, y, mo, d, h, mi, zone] = match;
	const year = Number(y);
	const month = Number(mo);
	const day = Number(d);
	if (year < 2000 || year > 2100) return undefined;
	const probe = new Date(Date.UTC(year, month - 1, day));
	if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return undefined;
	const moment: LifeMoment = { date: `${y}-${mo}-${d}` };
	if (h === undefined || mi === undefined) return moment;
	if (Number(h) > 23 || Number(mi) > 59) return undefined;
	moment.time = `${h}:${mi}`;
	if (!zone) return moment;
	if (zone === "Z") return { ...moment, offsetMin: 0 };
	const digits = zone.slice(1).replace(":", "");
	const hours = Number(digits.slice(0, 2));
	const minutes = Number(digits.slice(2));
	if (hours > 14 || minutes > 59) return undefined;
	const offset = hours * 60 + minutes;
	return { ...moment, offsetMin: zone.startsWith("-") ? -offset : offset };
}

export function ldBlocks(html: string): unknown[] {
	const source = html.length > LIFE_LIMITS.html ? html.slice(0, LIFE_LIMITS.html) : html;
	const opener = /<script\b/gi;
	const closer = /<\/script/gi;
	const blocks: unknown[] = [];
	let at = 0;
	for (let scripts = 0; scripts < LIFE_LIMITS.scripts && blocks.length < LIFE_LIMITS.blocks; scripts++) {
		opener.lastIndex = at;
		const open = opener.exec(source);
		if (!open) break;
		const tagEnd = source.indexOf(">", open.index);
		if (tagEnd === -1) break;
		closer.lastIndex = tagEnd;
		const close = closer.exec(source);
		if (!close) break;
		at = close.index + close[0].length;
		if (tagEnd - open.index > MAX_TAG) continue;
		if (!LD_TYPE.test(source.slice(open.index, tagEnd))) continue;
		const body = source.slice(tagEnd + 1, close.index);
		if (body.length > LIFE_LIMITS.blockChars) continue;
		try {
			blocks.push(JSON.parse(body));
		} catch {
			continue;
		}
	}
	return blocks;
}

function typesOf(node: Json): string[] {
	const raw = field(node, "@type");
	const list = Array.isArray(raw) ? raw.slice(0, 4) : [raw];
	const names: string[] = [];
	for (const item of list) {
		if (typeof item !== "string" || item.length > 120) continue;
		names.push(item.slice(Math.max(item.lastIndexOf("/"), item.lastIndexOf("#")) + 1));
	}
	return names;
}

type Known = "ParcelDelivery" | "Order" | "FlightReservation" | "Invoice";

function knownType(node: Json): Known | null {
	for (const name of typesOf(node)) {
		if (name === "ParcelDelivery" || name === "Order" || name === "FlightReservation" || name === "Invoice") return name;
	}
	return null;
}

function typedNodes(blocks: unknown[]): { type: Known; node: Json }[] {
	const found: { type: Known; node: Json }[] = [];
	let budget: number = LIFE_LIMITS.nodes;
	const visit = (value: unknown, depth: number) => {
		if (budget <= 0 || depth > LIFE_LIMITS.depth || value === null || typeof value !== "object") return;
		budget--;
		if (Array.isArray(value)) {
			for (const item of value) {
				if (budget <= 0) return;
				visit(item, depth + 1);
			}
			return;
		}
		const node = value as Json;
		const type = knownType(node);
		if (type) {
			found.push({ type, node });
			return;
		}
		for (const key of Object.keys(node)) {
			if (budget <= 0) return;
			visit(node[key], depth + 1);
		}
	};
	for (const block of blocks) visit(block, 0);
	return found;
}

type OrderState = PackageStatus | "void" | undefined;

function orderState(value: unknown): OrderState {
	const text = cleanText(value, 120);
	if (!text) return undefined;
	const name = text.slice(Math.max(text.lastIndexOf("/"), text.lastIndexOf("#")) + 1);
	if (name === "OrderDelivered") return "delivered";
	if (name === "OrderInTransit") return "shipped";
	if (name === "OrderProcessing" || name === "OrderPaymentDue") return "ordered";
	if (name === "OrderCancelled" || name === "OrderReturned" || name === "OrderProblem") return "void";
	return undefined;
}

function itemName(order: Json | null): string | undefined {
	const ordered = record(first(field(order, "orderedItem")));
	const offer = record(first(field(order, "acceptedOffer")));
	return (
		plainName(first(field(ordered, "orderedItem")), 60) ??
		plainName(ordered, 60) ??
		plainName(first(field(offer, "itemOffered")), 60)
	);
}

function packageFrom(delivery: Json | null, order: Json | null): PackageFact | null {
	const state = orderState(field(order, "orderStatus"));
	if (state === "void") return null;
	const fact: PackageFact = { kind: "package", basis: "markup" };
	if (state) fact.status = state;
	const tracking = trackingCode(field(delivery, "trackingNumber"));
	if (tracking) fact.tracking = tracking;
	const number = orderCode(field(order, "orderNumber"));
	if (number) fact.order = number;
	const carrier = plainName(field(delivery, "carrier"), 40, CARRIER) ?? plainName(field(delivery, "provider"), 40, CARRIER);
	if (carrier) fact.carrier = carrier;
	const item = plainName(first(field(delivery, "itemShipped")), 60) ?? itemName(order);
	if (item) fact.item = item;
	const arrives =
		parseMoment(field(delivery, "expectedArrivalUntil")) ?? parseMoment(field(delivery, "expectedArrivalFrom"));
	if (arrives) fact.arrives = arrives;
	if (!fact.tracking && !fact.order) return null;
	return fact;
}

function readParcel(node: Json): PackageFact | null {
	return packageFrom(node, record(first(field(node, "partOfOrder"))));
}

function readOrder(node: Json): PackageFact | null {
	const delivery = record(first(field(node, "orderDelivery")));
	const state = orderState(field(node, "orderStatus"));
	if (!delivery && state !== "shipped" && state !== "delivered") return null;
	return packageFrom(delivery, node);
}

function airport(value: unknown): string | undefined {
	return code(field(record(value), "iataCode"), AIRPORT);
}

function readFlight(node: Json): FlightFact | null {
	const status = cleanText(field(node, "reservationStatus"), 120);
	if (status && /cancel/i.test(status)) return null;
	const flight = record(first(field(node, "reservationFor")));
	if (!flight) return null;
	const departs = parseMoment(field(flight, "departureTime"));
	if (!departs) return null;
	const fact: FlightFact = { kind: "flight", basis: "markup", departs };
	const airline = code(field(record(field(flight, "airline")), "iataCode"), AIRLINE);
	const number = cleanText(field(flight, "flightNumber"), 10)?.toUpperCase();
	if (number && airline && FLIGHT_NUMBER.test(number)) fact.flight = `${airline} ${number}`;
	else if (number) {
		const whole = FLIGHT_CODE.exec(number);
		if (whole) fact.flight = `${whole[1]} ${whole[2]}`;
	}
	const from = airport(field(flight, "departureAirport"));
	if (from) fact.from = from;
	const to = airport(field(flight, "arrivalAirport"));
	if (to) fact.to = to;
	const arrives = parseMoment(field(flight, "arrivalTime"));
	if (arrives) fact.arrives = arrives;
	const confirmation = code(field(node, "reservationNumber") ?? field(node, "reservationId"), CONFIRMATION, true);
	if (confirmation) fact.confirmation = confirmation;
	return fact;
}

function amountOf(value: unknown): LifeAmount | undefined {
	const node = record(value);
	if (!node) return undefined;
	const currency = cleanText(field(node, "priceCurrency") ?? field(node, "currency"), 3);
	if (!currency || !CURRENCY.test(currency)) return undefined;
	const raw = cleanText(field(node, "price") ?? field(node, "value"), 14);
	if (!raw || !MONEY.test(raw)) return undefined;
	return { value: /\.\d$/.test(raw) ? `${raw}0` : raw, currency };
}

function readInvoice(node: Json): BillFact | null {
	const status = cleanText(field(node, "paymentStatus"), 120);
	if (status && /PaymentComplete|PaymentAutomaticallyApplied|^paid$/i.test(status)) return null;
	const due = parseMoment(field(node, "paymentDueDate") ?? field(node, "paymentDue"));
	if (!due) return null;
	const fact: BillFact = { kind: "bill", basis: "markup", due: { date: due.date } };
	const amount = amountOf(field(node, "totalPaymentDue")) ?? amountOf(field(node, "minimumPaymentDue"));
	if (amount) fact.amount = amount;
	return fact;
}

function read(type: Known, node: Json): LifeFact | null {
	switch (type) {
		case "ParcelDelivery":
			return readParcel(node);
		case "Order":
			return readOrder(node);
		case "FlightReservation":
			return readFlight(node);
		case "Invoice":
			return readInvoice(node);
	}
}

export function readMarkup(html: string): LifeFact[] {
	const facts: LifeFact[] = [];
	for (const { type, node } of typedNodes(ldBlocks(html))) {
		const fact = read(type, node);
		if (fact) facts.push(fact);
	}
	return facts;
}
