import { addDays, format, isSameDay, isSameYear, nextMonday, set } from "date-fns";
import type { ScheduledProblem, ScheduledState, ScheduledStatus } from "./types";

export const LATE_SEND_MS = 60 * 60_000;
export const CLAIM_STALE_MS = 5 * 60_000;
export const RETRY_MS = 2 * 60_000;
export const MAX_AHEAD_MS = 365 * 86_400_000;
export const CHECK_MS = 30_000;
export const RUN_LIMIT = 5;

const MORNING = { hours: 9, minutes: 0, seconds: 0, milliseconds: 0 };
const AFTERNOON = { hours: 14, minutes: 0, seconds: 0, milliseconds: 0 };

export function sendAtFor(at: string, now = new Date()): Date | null {
	const due = new Date(at);
	const ahead = due.getTime() - now.getTime();
	if (!Number.isFinite(ahead) || ahead <= 0 || ahead > MAX_AHEAD_MS) return null;
	return due;
}

export function lateBy(dueAt: Date, now: Date): number {
	return Math.max(0, now.getTime() - dueAt.getTime());
}

export function stateOf(row: { status: ScheduledStatus; dueAt: Date }, now: Date): Exclude<ScheduledState, "unreadable"> {
	if (row.status === "held") return "held";
	if (row.status !== "waiting") return "sending";
	return now.getTime() - row.dueAt.getTime() > LATE_SEND_MS ? "late" : "waiting";
}

export function dueNow(
	row: { status: ScheduledStatus; dueAt: Date; problem: ScheduledProblem | null; updatedAt: Date },
	now: Date,
): boolean {
	if (row.status !== "waiting") return false;
	const late = now.getTime() - row.dueAt.getTime();
	if (late < 0 || late > LATE_SEND_MS) return false;
	return row.problem !== "offline" || Math.abs(now.getTime() - row.updatedAt.getTime()) >= RETRY_MS;
}

export function claimIsStale(claimedAt: Date | null, now: Date): boolean {
	return !claimedAt || Math.abs(now.getTime() - claimedAt.getTime()) >= CLAIM_STALE_MS;
}

export function needsRun(items: readonly { state: ScheduledState; dueAt: string }[], now: Date): boolean {
	return items.some((item) => item.state === "sending" || (item.state === "waiting" && Date.parse(item.dueAt) <= now.getTime()));
}

export type SendAtPreset = { id: "hour" | "afternoon" | "tomorrow" | "monday"; label: string; at: Date };

export function sendAtPresets(now = new Date()): SendAtPreset[] {
	const presets: SendAtPreset[] = [{ id: "hour", label: "In 1 hour", at: new Date(now.getTime() + 3_600_000) }];
	const afternoon = set(now, AFTERNOON);
	if (now.getHours() < 12) presets.push({ id: "afternoon", label: "This afternoon", at: afternoon });
	const tomorrow = set(addDays(now, 1), MORNING);
	presets.push({ id: "tomorrow", label: "Tomorrow morning", at: tomorrow });
	const monday = set(nextMonday(now), MORNING);
	if (!isSameDay(monday, tomorrow)) presets.push({ id: "monday", label: "Monday morning", at: monday });
	return presets;
}

export function zoneLabel(date: Date): string {
	const part = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(date).find((p) => p.type === "timeZoneName");
	return part?.value ?? "";
}

export function sendAtLabel(at: string | Date, now = new Date()): string {
	const due = new Date(at);
	const time = format(due, "HH:mm");
	if (isSameDay(due, now)) return `today at ${time}`;
	if (isSameDay(due, addDays(now, 1))) return `tomorrow at ${time}`;
	return `${format(due, isSameYear(due, now) ? "EEE d MMM" : "d MMM yyyy")} at ${time}`;
}

export function sendAtLabelWithZone(at: string | Date, now = new Date()): string {
	const zone = zoneLabel(new Date(at));
	return zone ? `${sendAtLabel(at, now)} (${zone})` : sendAtLabel(at, now);
}

export function lateLabel(ms: number): string {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 1) return "";
	return minutes === 1 ? "1 minute late" : `${minutes} minutes late`;
}

export function signOutNote(count: number): string {
	if (count <= 0) return "";
	return count === 1
		? "1 scheduled message stays on this computer. It will not be sent until you sign in to that mailbox again."
		: `${count} scheduled messages stay on this computer. They will not be sent until you sign in to that mailbox again.`;
}

export function sendNowFailure(state: ScheduledState, problem: ScheduledProblem): string {
	if (problem !== "offline") return problemText({ state: "held", problem });
	if (state === "waiting") return problemText({ state, problem });
	return "Raven can't reach the mail server. Try again when you are online.";
}

export function problemText(item: { state: ScheduledState; problem: ScheduledProblem | null }): string {
	if (item.state === "unreadable") return "Raven can't read this message any more. It was not sent.";
	if (item.problem === "unsure") return "This may have been sent. Check Sent before you send it again.";
	if (item.problem === "sign-in") return "Not sent. The mail server did not accept this mailbox's password.";
	if (item.problem === "refused") return "Not sent. The mail server refused this message.";
	if (item.state === "late") {
		return item.problem === "offline"
			? "Not sent. Raven could not reach the mail server at that time."
			: "Not sent. Raven was not running at that time.";
	}
	if (item.problem === "offline") return "Raven can't reach the mail server. It will try again.";
	if (item.state === "sending") return "Sending now.";
	return "";
}
