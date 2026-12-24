import "server-only";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { withStore } from "@/lib/db/store";
import { scheduledSends, type ScheduledSendRow } from "@/lib/db/schema";
import type { ScheduledStatus } from "./types";

export type ScheduledMeta = Omit<ScheduledSendRow, "body">;

const meta = {
	id: scheduledSends.id,
	accountKey: scheduledSends.accountKey,
	sealed: scheduledSends.sealed,
	dueAt: scheduledSends.dueAt,
	status: scheduledSends.status,
	problem: scheduledSends.problem,
	claimedAt: scheduledSends.claimedAt,
	sentAt: scheduledSends.sentAt,
	createdAt: scheduledSends.createdAt,
	updatedAt: scheduledSends.updatedAt,
};

const mine = (accountKey: string, id: string) => and(eq(scheduledSends.accountKey, accountKey), eq(scheduledSends.id, id));

export function listScheduled(accountKey: string): Promise<ScheduledMeta[]> {
	return withStore((db) =>
		db.select(meta).from(scheduledSends).where(eq(scheduledSends.accountKey, accountKey)).orderBy(asc(scheduledSends.dueAt)),
	);
}

export async function countScheduled(accountKey: string): Promise<number> {
	const [row] = await withStore((db) =>
		db.select({ n: sql<number>`count(*)::int` }).from(scheduledSends).where(eq(scheduledSends.accountKey, accountKey)),
	);
	return row?.n ?? 0;
}

export async function insertScheduled(values: typeof scheduledSends.$inferInsert): Promise<ScheduledMeta | null> {
	const [row] = await withStore((db) => db.insert(scheduledSends).values(values).onConflictDoNothing().returning(meta));
	return row ?? null;
}

export async function readScheduled(accountKey: string, id: string): Promise<ScheduledSendRow | null> {
	const [row] = await withStore((db) => db.select().from(scheduledSends).where(mine(accountKey, id)));
	return row ?? null;
}

export async function moveScheduled(
	accountKey: string,
	id: string,
	from: readonly ScheduledStatus[],
	patch: Partial<Pick<typeof scheduledSends.$inferInsert, "dueAt" | "status" | "problem" | "claimedAt" | "sentAt">>,
	dueBy?: Date,
): Promise<ScheduledMeta | null> {
	const [row] = await withStore((db) =>
		db
			.update(scheduledSends)
			.set({ ...patch, updatedAt: new Date() })
			.where(
				and(mine(accountKey, id), inArray(scheduledSends.status, [...from]), dueBy ? lte(scheduledSends.dueAt, dueBy) : undefined),
			)
			.returning(meta),
	);
	return row ?? null;
}

export async function dropScheduled(accountKey: string, id: string, from: readonly ScheduledStatus[]): Promise<boolean> {
	const rows = await withStore((db) =>
		db
			.delete(scheduledSends)
			.where(and(mine(accountKey, id), inArray(scheduledSends.status, [...from])))
			.returning({ id: scheduledSends.id }),
	);
	return rows.length > 0;
}
