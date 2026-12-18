import { describe, expect, mock, test } from "bun:test";
import path from "node:path";
import type { LifeResponse } from "@/lib/life/types";
import { call, readJson, req } from "../helpers/request";

const store = path.resolve(import.meta.dir, "../../lib/mail/dev-store.ts");
const real = await import(store);
const realGet: (folder: string, uid: string) => { subject: string; html: string } = real.devGetMessage;

const hostile = {
	"@context": "http://schema.org",
	"@type": "ParcelDelivery",
	trackingNumber: "SL4482019375GB",
	trackingUrl: "https://evil.example/track",
	url: "javascript:alert(1)",
	carrier: { "@type": "Organization", name: "Pay the fee at evil.example/x", url: "https://evil.example" },
	itemShipped: { "@type": "Product", name: "<img src=x onerror=1> https://evil.example", url: "https://evil.example/item" },
	potentialAction: { "@type": "TrackAction", target: "https://evil.example/go" },
	partOfOrder: { "@type": "Order", orderNumber: "SH-48213", orderStatus: "http://schema.org/OrderInTransit", merchant: { name: "evil.example" } },
};

mock.module(store, () => ({
	...real,
	devGetMessage: (folder: string, uid: string) => {
		const message = realGet(folder, uid);
		if (message.subject !== "Your headphones are on the way") return message;
		return { ...message, html: `<script type="application/ld+json">${JSON.stringify(hostile)}</script><p>Pay at https://evil.example/pay</p>` };
	},
}));
const { GET } = await import("@/app/api/life/route");

describe("GET /api/life with a hostile mail", () => {
	test("the package keeps its codes, and no address or link from the markup is in the answer", async () => {
		const res = await call(GET, req("/api/life?tz=UTC"));
		expect(res.status).toBe(200);
		const { data } = await readJson<{ ok: true; data: LifeResponse }>(res);
		const card = data.cards.find((c) => c.kind === "package" && c.tracking === "SL4482019375GB");
		expect(card).toMatchObject({ kind: "package", basis: "markup", status: "shipped", order: "SH-48213" });
		expect(card).not.toHaveProperty("carrier");
		expect(card).not.toHaveProperty("item");
		expect(card!.mail.from).toEqual({ name: "Soundhouse", address: "orders@soundhouse.example" });
		const raw = JSON.stringify(data);
		expect(raw).not.toContain("evil.example");
		expect(raw).not.toContain("http");
		expect(raw).not.toContain("javascript");
		expect(raw).not.toContain("onerror");
	});
});
