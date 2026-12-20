import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { openTestDb } from "@/test/helpers/local-db";

const local = openTestDb();
const { withDb } = await import("@/lib/db");
const { scheduledSends } = await import("@/lib/db/schema");
const { countScheduled, dropScheduled, insertScheduled, listScheduled, moveScheduled, readScheduled } = await import("./repo");

const due = new Date("2026-12-18T11:00:00Z");
const now = new Date("2026-12-18T11:00:30Z");
let id = "";

beforeEach(async () => {
	await withDb((db) => db.delete(scheduledSends));
	id = crypto.randomUUID();
	await insertScheduled({ id, accountKey: "me", sealed: "summary", body: "the-body", dueAt: due });
});

afterAll(() => local.close());

describe("the scheduled mail table", () => {
	test("a new row waits, and the list leaves the body out", async () => {
		const [row] = await listScheduled("me");
		expect(row).toMatchObject({ id, accountKey: "me", sealed: "summary", status: "waiting", problem: null, claimedAt: null, sentAt: null });
		expect(row).not.toHaveProperty("body");
		expect((await readScheduled("me", id))!.body).toBe("the-body");
		expect(await countScheduled("me")).toBe(1);
	});

	test("ten claims at once: one wins", async () => {
		const claims = await Promise.all(
			Array.from({ length: 10 }, () => moveScheduled("me", id, ["waiting"], { status: "sending", claimedAt: now }, now)),
		);
		expect(claims.filter(Boolean)).toHaveLength(1);
		expect((await readScheduled("me", id))!.status).toBe("sending");
	});

	test("a claim never takes mail whose time is still ahead", async () => {
		const early = new Date(due.getTime() - 1);
		expect(await moveScheduled("me", id, ["waiting"], { status: "sending", claimedAt: early }, early)).toBeNull();
		expect(await moveScheduled("me", id, ["waiting"], { status: "sending", claimedAt: due }, due)).toMatchObject({ status: "sending" });
	});

	test("a claimed row can't be moved, dropped or claimed again from the open states", async () => {
		await moveScheduled("me", id, ["waiting"], { status: "sending", claimedAt: now });
		expect(await moveScheduled("me", id, ["waiting", "held"], { dueAt: new Date("2027-01-01T00:00:00Z"), status: "waiting" })).toBeNull();
		expect(await dropScheduled("me", id, ["waiting", "held"])).toBe(false);
		expect((await readScheduled("me", id))!.dueAt).toEqual(due);
	});

	test("every read and write is fenced to its mailbox", async () => {
		expect(await listScheduled("you")).toEqual([]);
		expect(await countScheduled("you")).toBe(0);
		expect(await readScheduled("you", id)).toBeNull();
		expect(await moveScheduled("you", id, ["waiting"], { status: "sending" })).toBeNull();
		expect(await dropScheduled("you", id, ["waiting"])).toBe(false);
		expect((await readScheduled("me", id))!.status).toBe("waiting");
	});

	test("drop reports whether a row went", async () => {
		expect(await dropScheduled("me", id, ["waiting"])).toBe(true);
		expect(await dropScheduled("me", id, ["waiting"])).toBe(false);
		expect(await listScheduled("me")).toEqual([]);
	});

	test("a mail with 20 MB of files is stored and read back whole", async () => {
		const big = "A".repeat(27_000_000);
		const other = crypto.randomUUID();
		await insertScheduled({ id: other, accountKey: "me", sealed: "s", body: big, dueAt: due });
		expect((await readScheduled("me", other))!.body.length).toBe(big.length);
		expect((await listScheduled("me")).find((row) => row.id === other)).not.toHaveProperty("body");
	});
});
