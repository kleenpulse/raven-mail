import "server-only";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { dbConfigured, withDb, withDbAtomic } from "@/lib/db";
import {
	blockedSenders,
	followUps,
	integrationEvents,
	integrations,
	mailRules,
	overviewBoard,
	ruleEvents,
	scheduledSends,
	tourProgress,
} from "@/lib/db/schema";
import { tenantKey } from "@/lib/integrations/crypto";
import type { ScheduledStatus } from "@/lib/scheduled/types";
import type { MailSession } from "@/lib/session";
import type { DeletedSavedData, SavedCounts } from "./types";

type AccountTable = PgTable & { accountKey: PgColumn };

export const ACCOUNT_TABLES: readonly AccountTable[] = [
	ruleEvents,
	mailRules,
	integrationEvents,
	integrations,
	blockedSenders,
	followUps,
	scheduledSends,
	overviewBoard,
	tourProgress,
];

export async function countSavedData(session: MailSession): Promise<SavedCounts | null> {
	if (!dbConfigured()) return null;
	const key = tenantKey(session);
	return withDb(async (db) => {
		const count = (table: AccountTable, only?: SQL) => db.$count(table, and(eq(table.accountKey, key), only));
		const [rules, blocked, reminders, connections, activity, scheduled] = await Promise.all([
			count(mailRules),
			count(blockedSenders),
			count(followUps, eq(followUps.status, "open")),
			count(integrations),
			count(integrationEvents),
			count(scheduledSends, inArray(scheduledSends.status, ["waiting", "held"])),
		]);
		return { rules, blocked, reminders, connections, activity, scheduled };
	});
}

export async function deleteSavedData(session: MailSession): Promise<DeletedSavedData> {
	const key = tenantKey(session);
	const [scheduled] = await withDbAtomic((q) => [
		q.delete(scheduledSends).where(eq(scheduledSends.accountKey, key)).returning({ status: scheduledSends.status }),
		...ACCOUNT_TABLES.filter((table) => table !== scheduledSends).map((table) => q.delete(table).where(eq(table.accountKey, key))),
	]);
	return { midSend: (scheduled as { status: ScheduledStatus }[]).filter((row) => row.status === "sending").length };
}
