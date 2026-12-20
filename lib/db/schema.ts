import {
	bigint,
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import {
	CONNECTION_KINDS,
	CONNECTION_STATUSES,
	EVENT_ACTIONS,
	EVENT_OUTCOMES,
	EVENT_TARGETS,
	type ConnectionMeta,
	type LastError,
} from "../integrations/types"; // relative: drizzle-kit loads this file outside Next's alias resolution
import { TOUR_VOICES } from "../tour/types";
import { BOARD_PARTS, type LayoutData, type WidgetsData } from "../overview-board/types";
import { RULE_ACTIONS, RULE_ENGINES } from "../rules/types";
import { BLOCK_KINDS } from "../blocks/types";
import { FOLLOW_UP_STATUSES } from "../follow-ups/types";
import { SCHEDULED_PROBLEMS, SCHEDULED_STATUSES } from "../scheduled/types";

/*
 * Tenancy: every row carries `account_key` — an HMAC of the mailbox identity
 * (see lib/integrations/crypto.ts). No email address is ever stored.
 */

const timestamps = {
	createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const integrations = pgTable(
	"integrations",
	{
		// App-generated: the id is bound into the secret's AEAD tag before insert.
		id: uuid("id").primaryKey(),
		accountKey: text("account_key").notNull(),
		kind: text("kind", { enum: CONNECTION_KINDS }).notNull(),
		label: text("label").notNull(),
		status: text("status", { enum: CONNECTION_STATUSES }).notNull().default("active"),
		/** Sealed JSON `{ url, signingSecret? }` — never leaves the server. */
		secret: text("secret").notNull(),
		/** HMAC of the normalised URL, so the same webhook can't be added twice. */
		fingerprint: text("fingerprint").notNull(),
		/** Masked URL for display. */
		hint: text("hint").notNull(),
		meta: jsonb("meta").$type<ConnectionMeta>().notNull().default({}),
		failureStreak: integer("failure_streak").notNull().default(0),
		lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
		lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
		lastError: jsonb("last_error").$type<LastError>(),
		...timestamps,
	},
	(t) => [
		uniqueIndex("integrations_account_fingerprint_idx").on(t.accountKey, t.fingerprint),
		index("integrations_account_idx").on(t.accountKey, t.createdAt),
	],
);

export const integrationEvents = pgTable(
	"integration_events",
	{
		id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
		accountKey: text("account_key").notNull(),
		integrationId: uuid("integration_id").references(() => integrations.id, { onDelete: "set null" }),
		target: text("target", { enum: EVENT_TARGETS }).notNull(),
		action: text("action", { enum: EVENT_ACTIONS }).notNull(),
		outcome: text("outcome", { enum: EVENT_OUTCOMES }).notNull(),
		/** Connection label at the time — history stays readable after rename/disconnect. */
		label: text("label"),
		summary: text("summary").notNull(),
		errorCode: text("error_code"),
		latencyMs: integer("latency_ms"),
		attempts: integer("attempts"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		index("integration_events_account_idx").on(t.accountKey, t.id.desc()),
		index("integration_events_integration_idx").on(t.integrationId, t.id.desc()),
	],
);

/** Welcome-tour progress + narration accent, one row per mailbox. */
export const tourProgress = pgTable("tour_progress", {
	accountKey: text("account_key").primaryKey(),
	completed: boolean("completed").notNull().default(false),
	skipped: boolean("skipped").notNull().default(false),
	lastStep: integer("last_step").notNull().default(0),
	voice: text("voice", { enum: TOUR_VOICES }).notNull().default("us"),
	/** Client-stamped change time — the last-write-wins clock, not a server audit time. */
	updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/**
 * The Overview board a user arranged, one row per part: a layout for each
 * board width (`lg`, `md`, `sm`) and which cards are on (`widgets`). Parts
 * sync on their own, so a phone moving cards never undoes a card removed on a
 * computer. Card ids and grid cells only; nothing from mail is stored.
 */
export const overviewBoard = pgTable(
	"overview_board",
	{
		accountKey: text("account_key").notNull(),
		part: text("part", { enum: BOARD_PARTS }).notNull(),
		/** `{ items }` for a layout, `{ on, known }` for `widgets`. The change time is only in `updated_at`. */
		data: jsonb("data").$type<LayoutData | WidgetsData>().notNull(),
		/** Client-stamped change time — the last-write-wins clock, not a server audit time. */
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
	},
	(t) => [primaryKey({ columns: [t.accountKey, t.part] })],
);

/*
 * Rules, blocked senders and reminders. What the user typed or what came from
 * mail (criteria, addresses, subjects) is sealed per row (lib/db/sealed.ts),
 * bound to `account_key|id`, so no address is stored in the clear.
 */

export const mailRules = pgTable(
	"mail_rules",
	{
		// App-generated: the id is bound into the seal before insert.
		id: uuid("id").primaryKey(),
		accountKey: text("account_key").notNull(),
		/** Sealed JSON `{ criteria, folder? }`. */
		sealed: text("sealed").notNull(),
		action: text("action", { enum: RULE_ACTIONS }).notNull(),
		enabled: boolean("enabled").notNull().default(true),
		/** Rules run in this order. */
		position: integer("position").notNull(),
		...timestamps,
	},
	(t) => [index("mail_rules_account_idx").on(t.accountKey, t.position)],
);

export const blockedSenders = pgTable(
	"blocked_senders",
	{
		id: uuid("id").primaryKey(),
		accountKey: text("account_key").notNull(),
		kind: text("kind", { enum: BLOCK_KINDS }).notNull(),
		/** Keyed HMAC of the normalised value: dedupe without storing it. */
		fingerprint: text("fingerprint").notNull(),
		/** Sealed address or domain, for the Settings list. */
		sealed: text("sealed").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [uniqueIndex("blocked_senders_account_fingerprint_idx").on(t.accountKey, t.fingerprint)],
);

export const followUps = pgTable(
	"follow_ups",
	{
		id: uuid("id").primaryKey(),
		accountKey: text("account_key").notNull(),
		/** Sealed JSON `FollowUpTarget`: the sent message to watch for a reply. */
		sealed: text("sealed").notNull(),
		dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
		status: text("status", { enum: FOLLOW_UP_STATUSES }).notNull().default("open"),
		...timestamps,
	},
	(t) => [index("follow_ups_account_due_idx").on(t.accountKey, t.status, t.dueAt)],
);

export const scheduledSends = pgTable(
	"scheduled_sends",
	{
		id: uuid("id").primaryKey(),
		accountKey: text("account_key").notNull(),
		sealed: text("sealed").notNull(),
		body: text("body").notNull(),
		dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
		status: text("status", { enum: SCHEDULED_STATUSES }).notNull().default("waiting"),
		problem: text("problem", { enum: SCHEDULED_PROBLEMS }),
		claimedAt: timestamp("claimed_at", { withTimezone: true }),
		sentAt: timestamp("sent_at", { withTimezone: true }),
		...timestamps,
	},
	(t) => [index("scheduled_sends_account_due_idx").on(t.accountKey, t.status, t.dueAt)],
);

/*
 * One row per rule per message it judged. The row is claimed (inserted) before
 * any IMAP action, and only the run that inserted it acts, so two tabs running
 * rules at once can't both move a message.
 */
export const ruleEvents = pgTable(
	"rule_events",
	{
		// App-generated: the id is bound into the seal before insert.
		id: uuid("id").primaryKey(),
		accountKey: text("account_key").notNull(),
		ruleId: uuid("rule_id")
			.notNull()
			.references(() => mailRules.id, { onDelete: "cascade" }),
		/** Keyed HMAC of the rule, a hash of its wording, and the message: edit a rule and it judges again. */
		fingerprint: text("fingerprint").notNull(),
		action: text("action", { enum: RULE_ACTIONS }).notNull(),
		probability: real("probability").notNull(),
		applied: boolean("applied").notNull().default(false),
		undone: boolean("undone").notNull().default(false),
		engine: text("engine", { enum: RULE_ENGINES }).notNull(),
		/** Sealed JSON `{ subject, from, folder, uid, dest?, newUid?, why }`. */
		sealed: text("sealed").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		uniqueIndex("rule_events_rule_fingerprint_idx").on(t.ruleId, t.fingerprint),
		index("rule_events_account_idx").on(t.accountKey, t.createdAt.desc()),
	],
);

export type IntegrationRow = typeof integrations.$inferSelect;
export type IntegrationEventRow = typeof integrationEvents.$inferSelect;
export type MailRuleRow = typeof mailRules.$inferSelect;
export type BlockedSenderRow = typeof blockedSenders.$inferSelect;
export type FollowUpRow = typeof followUps.$inferSelect;
export type RuleEventRow = typeof ruleEvents.$inferSelect;
export type ScheduledSendRow = typeof scheduledSends.$inferSelect;
