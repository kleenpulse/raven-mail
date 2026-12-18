import { toThreadRef, type EnrichedRow } from "@/lib/insights/metrics";
import { INTENT_META } from "@/lib/jev/ask/catalog";
import { actionPhrase, actionVerb } from "@/lib/jev/ask/command";
import { plural } from "@/lib/jev/ask/format";
import type { AskAction, AskActionKind, AskPlan, Intent } from "@/lib/jev/ask/types";
import { RULE_CRITERIA_MAX } from "@/lib/rules/types";

export const ACT_LIMIT = 200;

export type Proposal = { headline: string; sentence: string; action?: AskAction; refused?: true };

const RULE_INTENTS: ReadonlySet<Intent> = new Set([
	"from_person",
	"find_topic",
	"receipts",
	"newsletters",
	"meetings",
	"security",
	"urgent",
]);

export function ruleWording(plan: AskPlan, text: string): string | undefined {
	const wording = text.trim();
	if (!wording || !RULE_INTENTS.has(plan.intent)) return undefined;
	if (plan.olderThanDays || plan.timeframe !== "any" || plan.unreadOnly || plan.scope !== "inbox") return undefined;
	if (plan.intent === "from_person") {
		return plan.sender && plan.keywords.length === 0 ? `Emails from ${plan.sender.address}` : undefined;
	}
	return `${wording[0]!.toUpperCase()}${wording.slice(1)}`.slice(0, RULE_CRITERIA_MAX);
}

export function refuseExclusion(kind: AskActionKind): Proposal {
	return {
		headline: "I can’t follow “except” or “not” yet",
		sentence: `Nothing changed. Tell me which mail to ${actionVerb(kind)}, and I’ll show you the list first. You can then leave out any row before you confirm.`,
		refused: true,
	};
}

function eligible(kind: AskActionKind, row: EnrichedRow): boolean {
	if (row.folder !== "inbox") return false;
	if (kind === "read") return !row.seen;
	if (kind === "star") return !row.flagged;
	return true;
}

export function proposeAction(
	kind: AskActionKind,
	rows: EnrichedRow[] | null,
	plan: AskPlan,
	now: number,
	wording?: string,
): Proposal {
	if (!rows) {
		return {
			headline: `Which mail should I ${actionVerb(kind)}?`,
			sentence: "Name a sender, a topic or a kind of mail, like receipts, newsletters or unread mail.",
		};
	}
	const label = plan.intent === "other" && plan.keywords.length === 0 ? "All Inbox mail" : INTENT_META[plan.intent].label;
	const window = plan.olderThanDays ? " I mostly read the last 30 days of mail, so older mail may be missing." : "";
	const understood = `Read as: ${label}.${window}`;
	const matched = rows.filter((row) => eligible(kind, row));
	if (matched.length === 0) {
		const inInbox = rows.some((row) => row.folder === "inbox");
		const why = !inInbox
			? "No Inbox mail matched."
			: kind === "read"
				? "All of it is already read."
				: "All of it is already starred.";
		return { headline: `Nothing to ${actionVerb(kind)}`, sentence: `${understood} ${why}` };
	}
	const targets = matched.slice(0, ACT_LIMIT).map((row) => toThreadRef(row, now));
	const capped = matched.length > targets.length ? ` This is the first ${targets.length} of ${matched.length}.` : "";
	return {
		headline: `${actionPhrase(kind, `${targets.length} ${plural(targets.length, "email")}`)}?`,
		sentence: `${understood}${capped} Nothing changes until you confirm.`,
		action: { kind, targets, total: matched.length, ...(wording ? { ruleWording: wording } : {}) },
	};
}
