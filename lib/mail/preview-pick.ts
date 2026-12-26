import { isTeamReply } from "@/lib/insights/teammate";
import type { EnvelopeRow } from "@/lib/insights/types";

const PREVIEW_COUNT = 15;
const SENT_PREVIEW_COUNT = 30;
const TEAM_REPLY_PREVIEW_COUNT = 30;

export function previewUids(batch: readonly EnvelopeRow[], folder: EnvelopeRow["folder"], self: readonly string[]): Set<number> {
	const newest = batch
		.filter((r) => folder === "sent" || (!r.listId && !r.autoSubmitted && !r.bulk))
		.sort((a, b) => b.uid - a.uid);
	const picked = newest.slice(0, folder === "sent" ? SENT_PREVIEW_COUNT : PREVIEW_COUNT);
	const teamReplies = newest.filter((r) => isTeamReply(r, self)).slice(0, TEAM_REPLY_PREVIEW_COUNT);
	return new Set([...picked, ...teamReplies].map((r) => r.uid));
}
