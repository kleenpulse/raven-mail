import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { eq, getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { openTestDb } from "@/test/helpers/local-db";
import { makeSession } from "@/test/helpers/session";

const realDeliver = await import("@/lib/mail/deliver");
let delivering: (() => Promise<never>) | null = null;
mock.module("@/lib/mail/deliver", () => ({
	...realDeliver,
	deliver: (...args: Parameters<typeof realDeliver.deliver>) => (delivering ? delivering() : realDeliver.deliver(...args)),
}));

const local = openTestDb();
const schema = await import("@/lib/db/schema");
const { withDb } = await import("@/lib/db");
const { tenantKey } = await import("@/lib/integrations/crypto");
const { ACCOUNT_TABLES, countSavedData, deleteSavedData } = await import("./service");
const { listScheduledSends, runScheduled, scheduleSend } = await import("@/lib/scheduled/service");

const me = makeSession();
const other = makeSession();
const myKey = tenantKey(me);
const otherKey = tenantKey(other);
const at = new Date("2026-12-23T12:00:00Z");

async function fill(accountKey: string) {
	const rule = crypto.randomUUID();
	const connection = crypto.randomUUID();
	await withDb(async (db) => {
		await db.insert(schema.mailRules).values({ id: rule, accountKey, sealed: "s", action: "star", position: 0 });
		await db.insert(schema.ruleEvents).values({ id: crypto.randomUUID(), accountKey, ruleId: rule, fingerprint: "f", action: "star", probability: 1, engine: "kage", sealed: "s" });
		await db.insert(schema.integrations).values({ id: connection, accountKey, kind: "webhook", label: "Hook", secret: "s", fingerprint: "f", hint: "h" });
		await db.insert(schema.integrationEvents).values([
			{ accountKey, integrationId: connection, target: "webhook", action: "test", outcome: "ok", summary: "one" },
			{ accountKey, target: "mail", action: "check", outcome: "ok", summary: "two" },
		]);
		await db.insert(schema.blockedSenders).values({ id: crypto.randomUUID(), accountKey, kind: "address", fingerprint: "f", sealed: "s" });
		await db.insert(schema.followUps).values([
			{ id: crypto.randomUUID(), accountKey, sealed: "s", dueAt: at },
			{ id: crypto.randomUUID(), accountKey, sealed: "s", dueAt: at, status: "done" },
		]);
		await db.insert(schema.scheduledSends).values([
			{ id: crypto.randomUUID(), accountKey, sealed: "s", body: "b", dueAt: at },
			{ id: crypto.randomUUID(), accountKey, sealed: "s", body: "b", dueAt: at, status: "held", problem: "unsure" },
			{ id: crypto.randomUUID(), accountKey, sealed: "s", body: "b", dueAt: at, status: "sending", claimedAt: new Date() },
			{ id: crypto.randomUUID(), accountKey, sealed: "s", body: "b", dueAt: at, status: "sent", claimedAt: at, sentAt: at },
		]);
		await db.insert(schema.overviewBoard).values({ accountKey, part: "lg", data: { items: null }, updatedAt: at });
		await db.insert(schema.tourProgress).values({ accountKey, updatedAt: at });
	});
}

async function rows(accountKey: string): Promise<Record<string, number>> {
	return withDb(async (db) => {
		const out: Record<string, number> = {};
		for (const table of ACCOUNT_TABLES) out[getTableName(table)] = await db.$count(table, eq(table.accountKey, accountKey));
		return out;
	});
}

const FULL = {
	rule_events: 1,
	mail_rules: 1,
	integration_events: 2,
	integrations: 1,
	blocked_senders: 1,
	follow_ups: 2,
	scheduled_sends: 4,
	overview_board: 1,
	tour_progress: 1,
};
const EMPTY = Object.fromEntries(Object.keys(FULL).map((name) => [name, 0]));

beforeEach(async () => {
	delivering = null;
	await withDb(async (db) => {
		for (const table of ACCOUNT_TABLES) await db.delete(table);
	});
});

afterAll(() => local.close());

describe("deleting the saved data of a mailbox", () => {
	test("the list holds every table that has an account key", () => {
		const exported: unknown[] = Object.values(schema);
		const keyed = exported.filter((value): value is PgTable => is(value, PgTable) && "accountKey" in getTableColumns(value));
		expect(ACCOUNT_TABLES.map(getTableName).sort()).toEqual(keyed.map(getTableName).sort());
	});

	test("it empties every table for this mailbox and none for another", async () => {
		await fill(myKey);
		await fill(otherKey);
		expect(await rows(myKey)).toEqual(FULL);
		expect(await deleteSavedData(me)).toEqual({ midSend: 1 });
		expect(await rows(myKey)).toEqual(EMPTY);
		expect(await rows(otherKey)).toEqual(FULL);
	});

	test("the counts are what the dialog shows: open reminders, and only mail that can still be cancelled", async () => {
		await fill(myKey);
		expect(await countSavedData(me)).toEqual({ rules: 1, blocked: 1, reminders: 1, connections: 1, activity: 2, scheduled: 2 });
		expect(await countSavedData(other)).toEqual({ rules: 0, blocked: 0, reminders: 0, connections: 0, activity: 0, scheduled: 0 });
	});

	test("when one table fails, nothing is deleted", async () => {
		await fill(myKey);
		await withDb(async (db) => {
			await db.execute(sql`create function refuse() returns trigger as $$ begin raise exception 'no'; end $$ language plpgsql`);
			await db.execute(sql`create trigger refuse before delete on tour_progress for each row execute function refuse()`);
		});
		try {
			const err = await deleteSavedData(me).catch((e: unknown) => e);
			expect(err).toMatchObject({ code: "db_unavailable" });
			expect(await rows(myKey)).toEqual(FULL);
		} finally {
			await withDb((db) => db.execute(sql`drop function refuse() cascade`));
		}
	});

	test("a mail that was mid-send cannot come back to the queue when the send then fails", async () => {
		const draft = { to: "bob@shop.example", subject: "Hi", text: "Hello" } as Parameters<typeof scheduleSend>[1]["draft"];
		await scheduleSend(me, { id: crypto.randomUUID(), draft, mode: "new" }, new Date(Date.now() - 1000));
		const started = Promise.withResolvers<void>();
		const fail = Promise.withResolvers<never>();
		delivering = () => {
			started.resolve();
			return fail.promise;
		};
		const run = runScheduled(me);
		await started.promise;
		expect(await deleteSavedData(me)).toEqual({ midSend: 1 });
		fail.reject(Object.assign(new Error("no route"), { code: "EDNS" }));
		expect(await run).toEqual({ items: [], sent: [] });
		expect((await listScheduledSends(me)).items).toEqual([]);
		expect(await rows(myKey)).toEqual(EMPTY);
	});
});
