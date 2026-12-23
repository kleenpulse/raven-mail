import { describe, expect, test } from "bun:test";
import { DELETE, GET } from "@/app/api/account/data/route";
import { call, readJson, req } from "../helpers/request";

type Err = { ok: false; code: string };

describe("/api/account/data without a database", () => {
	test("says that nothing is kept", async () => {
		const res = await call(GET, req("/api/account/data"));
		expect(res.status).toBe(200);
		expect(await readJson(res)).toEqual({ ok: true, data: null });
	});

	test("a delete is an error, never a success", async () => {
		const res = await call(DELETE, req("/api/account/data", { method: "DELETE" }));
		expect(res.status).toBe(503);
		expect((await readJson<Err>(res)).code).toBe("db_not_configured");
	});

	test("nobody gets in without a session, or from another site", async () => {
		expect((await call(GET, req("/api/account/data", { session: null }))).status).toBe(401);
		expect((await call(DELETE, req("/api/account/data", { method: "DELETE", session: null }))).status).toBe(401);
		expect((await call(DELETE, req("/api/account/data", { method: "DELETE", origin: "https://evil.example" }))).status).toBe(403);
	});
});
