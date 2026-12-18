import type { EnvelopeRow } from "@/lib/insights/types";
import { LIFE_LIMITS } from "./types";

const WORTH_READING =
	/\b(?:orders?|shipped|shipping|shipment|dispatch\w{0,3}|deliver\w{0,3}|arriv\w{0,3}|on (?:its|the|their) way|package|parcel|tracking|flights?|itinerary|e-?tickets?|boarding|booking|reservation|trip|invoice|bill|statement|payment|due)\b/i;

export function lifeCandidates(
	rows: readonly EnvelopeRow[],
	{ self, limit = LIFE_LIMITS.read }: { self: readonly string[]; limit?: number },
): { rows: EnvelopeRow[]; skipped: number } {
	const mine = new Set(self.map((address) => address.toLowerCase()));
	const worth = rows
		.filter(
			(row) =>
				row.folder === "inbox" &&
				Boolean(row.from.address) &&
				!mine.has(row.from.address.toLowerCase()) &&
				WORTH_READING.test(row.subject.slice(0, 300)),
		)
		.sort((a, b) => b.date - a.date);
	return { rows: worth.slice(0, limit), skipped: Math.max(0, worth.length - limit) };
}
