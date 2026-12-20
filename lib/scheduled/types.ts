import type { SendReminder } from "../follow-ups/types";

export const SCHEDULED_STATUSES = ["waiting", "sending", "sent", "held"] as const;
export type ScheduledStatus = (typeof SCHEDULED_STATUSES)[number];

export const SCHEDULED_PROBLEMS = ["offline", "sign-in", "refused", "unsure"] as const;
export type ScheduledProblem = (typeof SCHEDULED_PROBLEMS)[number];

export const SCHEDULED_MODES = ["new", "reply", "replyAll", "forward"] as const;
export type ScheduledMode = (typeof SCHEDULED_MODES)[number];

export const SCHEDULED_LIMIT = 50;

export type ScheduledSummary = {
	messageId: string;
	subject: string;
	to: string;
	files: number;
	mode: ScheduledMode;
};

export type ScheduledState = "waiting" | "late" | "sending" | "held" | "unreadable";

export type ScheduledView = ScheduledSummary & {
	id: string;
	dueAt: string;
	state: ScheduledState;
	problem: ScheduledProblem | null;
	createdAt: string;
};

export type SentScheduled = { subject: string; to: string; lateMs: number; reminder?: SendReminder };

export type SendOutcome =
	| { kind: "sent"; sent: SentScheduled }
	| { kind: "kept"; problem: ScheduledProblem }
	| { kind: "skipped" };

export type ScheduledList = { items: ScheduledView[]; sent: SentScheduled[] };
