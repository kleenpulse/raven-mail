import { describe, expect, test } from "bun:test";
import { GET } from "@/app/api/life/route";
import { LIFE_LIMITS, type LifeResponse } from "@/lib/life/types";
import { call, readJson, req } from "../helpers/request";

type Ok = { ok: true; data: LifeResponse };

const CARD_KEYS = new Set([
	"id",
	"kind",
	"basis",
	"mail",
	"status",
	"tracking",
	"carrier",
	"order",
	"item",
	"arrives",
	"flight",
	"from",
	"to",
	"departs",
	"confirmation",
	"due",
	"amount",
]);
const MAIL_KEYS = ["date", "folder", "from", "messageId", "subject", "uid"];

describe("GET /api/life", () => {
	test("401 without a session", async () => {
		const res = await call(GET, req("/api/life", { session: null }));
		expect(res.status).toBe(401);
	});

	test("unknown tz → 400", async () => {
		const res = await call(GET, req("/api/life?tz=Mars/Olympus_Mons"));
		expect(res.status).toBe(400);
		expect(await readJson(res)).toEqual({ ok: false, error: "Unknown time zone.", code: "bad_request" });
	});

	test("the dev mailbox shows its package, flight and bill", async () => {
		const res = await call(GET, req("/api/life?tz=UTC"));
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		const { ok, data } = await readJson<Ok>(res);
		expect(ok).toBe(true);
		expect(data.cards.length).toBeGreaterThanOrEqual(3);
		expect(data.cards.length).toBeLessThanOrEqual(LIFE_LIMITS.cards);
		expect(data.read).toBeGreaterThanOrEqual(3);
		expect(data.read).toBeLessThanOrEqual(LIFE_LIMITS.read);
		expect(data.skipped).toBeGreaterThanOrEqual(0);

		const parcel = data.cards.find((c) => c.kind === "package" && c.item === "Aria wireless headphones");
		expect(parcel).toMatchObject({ basis: "markup", status: "shipped", tracking: "SL4482019375GB", carrier: "Swiftline", order: "SH-48213" });
		expect(parcel!.mail.from).toEqual({ name: "Soundhouse", address: "orders@soundhouse.example" });

		const flight = data.cards.find((c) => c.kind === "flight");
		expect(flight).toMatchObject({ basis: "markup", flight: "NW 417", from: "LHR", to: "JFK", confirmation: "K7RQ2M" });
		expect(flight!.kind === "flight" && flight!.departs).toMatchObject({ time: "10:25", offsetMin: 0 });

		const bill = data.cards.find((c) => c.kind === "bill");
		expect(bill).toMatchObject({ basis: "text", amount: { value: "82.10", currency: "£" } });
		expect(bill!.mail.from.address).toBe("billing@brightgrid.example");
	});

	test("a card carries its facts and where the mail is, never the body or a link", async () => {
		const { data } = await readJson<Ok>(await call(GET, req("/api/life?tz=UTC")));
		for (const card of data.cards) {
			for (const key of Object.keys(card)) expect(CARD_KEYS.has(key)).toBe(true);
			expect(Object.keys(card.mail).sort()).toEqual(MAIL_KEYS);
			expect(card.mail.folder).toBe("INBOX");
			expect(card.mail.uid).toMatch(/^\d+$/);
		}
		const raw = JSON.stringify(data);
		expect(raw).not.toContain("http");
		expect(raw).not.toContain("<script");
		expect(raw).not.toContain("left our warehouse");
	});

	test("stale mail gives no card, and one package is one card", async () => {
		const { data } = await readJson<Ok>(await call(GET, req("/api/life?tz=UTC")));
		const packages = data.cards.filter((c) => c.kind === "package");
		for (const card of packages) {
			if (card.kind !== "package" || card.arrives) continue;
			expect(Date.now() - Date.parse(card.mail.date)).toBeLessThanOrEqual(14 * 86_400_000);
		}
		for (const pick of ["tracking", "order"] as const) {
			const numbers = packages.flatMap((c) => (c.kind === "package" && c[pick] ? [`${c.mail.from.address}:${c[pick]}`] : []));
			expect(new Set(numbers).size).toBe(numbers.length);
		}
		const headphones = packages.filter((c) => c.kind === "package" && c.order === "SH-48213");
		expect(headphones).toHaveLength(1);
		expect(headphones[0]!.mail.subject).toBe("Your headphones are on the way");
	});

	test("defaults to UTC, and a real zone is accepted", async () => {
		expect((await call(GET, req("/api/life"))).status).toBe(200);
		expect((await call(GET, req("/api/life?tz=America/New_York"))).status).toBe(200);
	});
});
