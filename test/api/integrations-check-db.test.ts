import { afterAll, expect, test } from "bun:test";
import { openTestDb } from "../helpers/local-db";
import { call, readNdjsonAll, req } from "../helpers/request";
import { makeSession } from "../helpers/session";

const local = openTestDb();
const { POST: CHECK } = await import("@/app/api/integrations/check/route");
const { withDb } = await import("@/lib/db");
const { integrationEvents } = await import("@/lib/db/schema");

afterAll(() => local.close());

test("a mailbox check is written down without the user's address", async () => {
	const good = makeSession();
	const bad = makeSession({ dev: false, imap: { host: "127.0.0.1", port: 1, secure: true } });
	for (const session of [good, bad]) await readNdjsonAll(await call(CHECK, req("/api/integrations/check", { json: { target: "mail" }, session })));
	const rows = await withDb((db) => db.select().from(integrationEvents));
	expect(rows.map((row) => [row.target, row.label, row.outcome]).sort()).toEqual([
		["mail", "Mailbox", "error"],
		["mail", "Mailbox", "ok"],
	]);
	for (const session of [good, bad]) expect(JSON.stringify(rows)).not.toContain(session.email);
}, 20_000);
