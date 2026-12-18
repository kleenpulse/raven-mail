import { describe, expect, test } from "bun:test";
import { GET } from "@/app/api/people/route";
import type { PersonPage } from "@/lib/insights/person";
import { sessionKey } from "@/lib/server/session-key";
import { call, readJson, req } from "../helpers/request";
import { makeSession, sessionCookie } from "../helpers/session";

type Ok<T> = { ok: true; data: T };
type Err = { ok: false; error: string; code: string };

const MAYA = "maya.chen@northwind.example";

async function person(address: string, extra = ""): Promise<Response> {
	return call(GET, req(`/api/people?${new URLSearchParams({ address })}${extra}`));
}

describe("GET /api/people", () => {
	test("401 without a session", async () => {
		const res = await call(GET, req(`/api/people?address=${MAYA}`, { session: null }));
		expect(res.status).toBe(401);
	});

	test("a known person → 200 with the page, never cached", async () => {
		const res = await person(MAYA, "&tz=UTC");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		const { ok, data } = await readJson<Ok<PersonPage>>(res);
		expect(ok).toBe(true);
		expect(data.v).toBe(1);
		expect(data.kind).toBe("person");
		expect(data.person).toEqual({ name: "Maya Chen", address: MAYA });
		expect(data.windowDays).toBe(30);
		expect(data.openDays).toBe(14);
		expect(data.received).toBeGreaterThan(0);
		expect(data.days).toHaveLength(30);
		expect(data.days.reduce((n, d) => n + d.received, 0)).toBe(data.received);
		expect(data.conversations.length).toBeGreaterThan(0);
		expect(data.conversations.length).toBeLessThanOrEqual(data.conversationsTotal);
		for (const reply of [data.yourReply!, data.theirReply!]) {
			expect(reply.samples).toBeGreaterThanOrEqual(0);
			if (reply.samples < 2) expect(reply.medianMin).toBeNull();
		}
	});

	test("letter case and spaces in the address do not change the answer", async () => {
		const plain = (await readJson<Ok<PersonPage>>(await person(MAYA))).data;
		const loud = (await readJson<Ok<PersonPage>>(await person(`  ${MAYA.toUpperCase()} `))).data;
		expect(loud.person).toEqual(plain.person);
		expect(loud.received).toBe(plain.received);
		expect(loud.sent).toBe(plain.sent);
	});

	test("a newsletter address → automated, with no reply times or open items", async () => {
		const { data } = await readJson<Ok<PersonPage>>(await person("digest@reads.example"));
		expect(data.kind).toBe("machine");
		expect(data.received).toBeGreaterThan(0);
		expect(data.yourReply).toBeNull();
		expect(data.theirReply).toBeNull();
		expect(data.clock).toBeNull();
		expect(data.needsReply).toEqual([]);
		expect(data.waitingOn).toEqual([]);
	});

	test("an address that never wrote → 200 and an empty page", async () => {
		const { data } = await readJson<Ok<PersonPage>>(await person("nobody@nowhere.example"));
		expect(data.received + data.sent).toBe(0);
		expect(data.lastAt).toBeNull();
		expect(data.conversations).toEqual([]);
	});

	test("the signed-in address is your own", async () => {
		const session = makeSession();
		const res = await call(GET, req(`/api/people?${new URLSearchParams({ address: session.email.toUpperCase() })}`, { session }));
		expect((await readJson<Ok<PersonPage>>(res)).data.kind).toBe("self");
	});

	test("another signed-in mailbox is your own too", async () => {
		const here = makeSession();
		const other = makeSession({ email: MAYA });
		const res = await call(
			GET,
			req(`/api/people?address=${MAYA}`, { session: null, account: sessionKey(here), headers: { cookie: `${sessionCookie(here)}; ${sessionCookie(other)}` } }),
		);
		expect(res.status).toBe(200);
		const { data } = await readJson<Ok<PersonPage>>(res);
		expect(data.kind).toBe("self");
		expect(data.yourReply).toBeNull();
	});

	test.each(["", "maya", "maya@", "Maya <maya.chen@northwind.example>", "a b@c.example", "<script>@x.example"])("address %p → 400", async (address) => {
		const res = await person(address);
		expect(res.status).toBe(400);
		expect(await readJson(res)).toEqual({ ok: false, error: "That is not an email address.", code: "bad_request" });
	});

	test("no address at all → 400", async () => {
		const res = await call(GET, req("/api/people"));
		expect(res.status).toBe(400);
		expect((await readJson<Err>(res)).code).toBe("bad_request");
	});

	test("an address over 320 characters → 400", async () => {
		const res = await person(`${"a".repeat(320)}@x.example`);
		expect(res.status).toBe(400);
		expect((await readJson<Err>(res)).code).toBe("bad_request");
	});

	test("unknown tz → 400", async () => {
		const res = await person(MAYA, "&tz=Mars/Olympus_Mons");
		expect(res.status).toBe(400);
		expect(await readJson(res)).toEqual({ ok: false, error: "Unknown time zone.", code: "bad_request" });
	});
});
