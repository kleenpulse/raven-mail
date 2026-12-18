import type { ThreadRow } from "@/lib/mail/thread";
import type { TriageCategory, TriageResult } from "@/lib/mail/types";

export const RUN_MOVES = ["archive", "keep", "later", "trash", "unsubscribe"] as const;
export type RunMove = (typeof RUN_MOVES)[number];

export type Proposed = "archive" | "keep" | "later";
export type Proposal = { move: Proposed; why: string };
export type Decision = { move: RunMove; proposed: Proposed };

export const RUN_LIMIT = 50;
export const UIDS_PER_CALL = 500;
const URGENT = 2 / 3;

const QUIET: Partial<Record<TriageCategory, string>> = {
	promotions: "Looks like a promotion",
	newsletters: "Looks like a newsletter",
	social: "Looks like a social notification",
	receipts: "Looks like a receipt",
	updates: "Looks like an automated update",
};

export const MOVE_LABEL: Record<RunMove, string> = {
	archive: "Archive",
	keep: "Keep",
	later: "Reply later",
	trash: "Trash",
	unsubscribe: "Unsubscribe",
};

export function runQueue(rows: readonly ThreadRow[], limit = RUN_LIMIT): ThreadRow[] {
	const newest = (a: ThreadRow, b: ThreadRow) => Date.parse(b.latest.date) - Date.parse(a.latest.date);
	const unread = rows.filter((r) => r.unread).sort(newest);
	const read = rows.filter((r) => !r.unread).sort(newest);
	return [...unread, ...read].slice(0, limit);
}

export function proposeMove(
	triage: Pick<TriageResult, "category" | "urgency" | "needsReply">,
	{ flagged, canArchive }: { flagged: boolean; canArchive: boolean },
): Proposal {
	if (flagged) return { move: "keep", why: "You starred this" };
	if (triage.needsReply) return { move: "later", why: "Looks like it needs a reply" };
	if (triage.urgency >= URGENT) return { move: "keep", why: "Looks urgent" };
	const quiet = QUIET[triage.category];
	if (quiet) return { move: canArchive ? "archive" : "keep", why: quiet };
	return { move: "keep", why: triage.category === "primary" ? "Looks like it is from a person" : "Not sure what this is" };
}

export type RunSummary = { total: number; byMove: Record<RunMove, number>; agreed: number };

export function summarize(decisions: readonly Decision[]): RunSummary {
	const byMove: Record<RunMove, number> = { archive: 0, keep: 0, later: 0, trash: 0, unsubscribe: 0 };
	let agreed = 0;
	for (const d of decisions) {
		byMove[d.move] += 1;
		if (d.move === d.proposed) agreed += 1;
	}
	return { total: decisions.length, byMove, agreed };
}

export type MoveSet = { uids: string[]; threadIds: string[] };
export type Unsubscribe = MoveSet & { key: string; uid: string; sender: string };
export type RunPlan = { archive: MoveSet; trash: MoveSet; read: string[]; star: string[]; unsubscribe: Unsubscribe[] };

function into(set: MoveSet, row: ThreadRow) {
	set.uids.push(...row.members.map((m) => m.uid));
	set.threadIds.push(...row.threadIds);
}

export function planRun(queue: readonly ThreadRow[], decisions: readonly Decision[]): RunPlan {
	const plan: RunPlan = { archive: { uids: [], threadIds: [] }, trash: { uids: [], threadIds: [] }, read: [], star: [], unsubscribe: [] };
	decisions.forEach((decision, i) => {
		const row = queue[i];
		if (!row) return;
		const unread = row.members.filter((m) => !m.flags.seen).map((m) => m.uid);
		switch (decision.move) {
			case "archive":
				into(plan.archive, row);
				return;
			case "trash":
				into(plan.trash, row);
				return;
			case "keep":
				plan.read.push(...unread);
				return;
			case "later":
				plan.read.push(...unread);
				if (!row.flagged) plan.star.push(row.latest.uid);
				return;
			case "unsubscribe":
				plan.unsubscribe.push({
					key: row.key,
					uid: row.latest.uid,
					sender: row.latest.from.name || row.latest.from.address,
					uids: row.members.map((m) => m.uid),
					threadIds: [...row.threadIds],
				});
				return;
		}
	});
	return plan;
}

export function chunk<T>(items: readonly T[], size = UIDS_PER_CALL): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

export function formatRunTime(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	const min = Math.floor(seconds / 60);
	const s = seconds % 60;
	if (min === 0) return `${s} s`;
	return s === 0 ? `${min} min` : `${min} min ${s} s`;
}
