import "server-only";
import type { MailSession } from "@/lib/session";
import { getSnapshot } from "@/lib/mail/snapshot";
import { computeOverview, enrichSnapshot, person, type EnrichedRow } from "@/lib/insights/metrics";
import type { Snapshot } from "@/lib/insights/types";
import { jevFor } from "@/lib/jev/client";
import { proposeAction, refuseExclusion, ruleWording } from "@/lib/jev/ask/act";
import { finalize, knownSenders, scanDetail, understoodDetail } from "@/lib/jev/ask/answer";
import { actionPhrase, readAsk } from "@/lib/jev/ask/command";
import { planAsk } from "@/lib/jev/ask/plan";
import { execute, honorsAge, type Ranked } from "@/lib/jev/ask/retrieve";
import { jevRank } from "@/lib/jev/ask/rank";
import { searchMailbox } from "@/lib/jev/ask/search";
import { narrator } from "@/lib/jev/ask/narrate";
import type { AskEvent, AskPlan, AskRequest } from "@/lib/jev/ask/types";
import { engineName } from "@/lib/jev/engines";

function enrichExtra(snapshot: Snapshot, rows: Snapshot["rows"], now: number, tz: string): EnrichedRow[] {
  if (rows.length === 0) return [];
  return enrichSnapshot({ ...snapshot, rows }, { now, tz }).rows;
}

/**
 * understand → search → rank → answer, streamed as events so the panel can
 * show Jev working. Counts and dates are computed here, never by Jev.
 */
export async function* runAsk(
  session: MailSession,
  request: AskRequest,
  { tz, signal }: { tz: string; signal?: AbortSignal },
): AsyncGenerator<AskEvent> {
  yield { type: "stage", stage: "understand", detail: "Reading your question" };

  const reading = readAsk(request.question);
  if (reading.kind && reading.excludes) {
    const blank = await planAsk({ question: "" }, [], null, signal, { fallbackTimeframe: "any" });
    const refusal = refuseExclusion(reading.kind);
    yield { type: "stage", stage: "understand", detail: `${actionPhrase(reading.kind, "mail")} · with some mail left out` };
    yield { type: "answer", answer: finalize(blank, request.question, { ...refusal, evidence: [], empty: true }, false, refusal) };
    return;
  }

  const jev = jevFor(session, { interactive: true });
  const now = Date.now();
  const snapshot = await getSnapshot(session, { days: 30 });
  const { rows, local, today } = enrichSnapshot(snapshot, { now, tz });
  const overview = computeOverview(snapshot, { now, tz, self: [session.email] });

  const acting = reading.kind !== null;
  const allUnread = reading.kind === "read" && !reading.text && !request.forcedIntent;
  const planned: AskRequest = { ...request, question: reading.text, ...(allUnread ? { forcedIntent: "unread_summary" } : {}) };
  const plan: AskPlan = await planAsk(planned, knownSenders(rows, session.email), reading.text ? jev : null, signal, {
    fallbackTimeframe: acting || reading.olderThanDays ? "any" : undefined,
  });
  if (reading.olderThanDays && honorsAge(plan.intent, acting)) plan.olderThanDays = reading.olderThanDays;
  if (acting) plan.scope = "inbox";
  if (request.context?.uid && request.context.folder && !plan.sender) {
    const current = rows.find((r) => r.path === request.context!.folder && String(r.uid) === request.context!.uid);
    if (current && (plan.intent === "from_person" || plan.intent === "response_time")) {
      plan.sender = person(current.folder === "inbox" ? current.from : (current.to[0] ?? current.from));
      plan.senderConfidence = 1;
    }
  }
  // "What needs my reply today?" means "as of today", not "arrived today".
  if ((plan.intent === "needs_reply" || plan.intent === "awaiting_others") && plan.timeframe === "today") {
    plan.timeframe = "any";
  }
  const understood = understoodDetail(plan);
  yield { type: "stage", stage: "understand", detail: reading.kind ? `${actionPhrase(reading.kind, "mail")} · ${understood}` : understood };
  if (signal?.aborted) return;

  let extra: EnrichedRow[] = [];
  const topical = (plan.intent === "find_topic" || plan.intent === "other") && plan.keywords.length > 0;
  if (topical) {
    yield { type: "stage", stage: "search", detail: `Searching your mailbox for “${plan.keywords.join(" ")}”` };
    const found = await searchMailbox(session, plan.keywords).catch(() => []);
    extra = enrichExtra(snapshot, found, now, tz);
  } else {
    yield { type: "stage", stage: "search", detail: scanDetail(plan, rows.length) };
  }

  const execution = execute(plan, { now, today, local, rows, overview, extraRows: extra, question: request.question, command: acting });
  let ranked: Ranked[] = execution.candidates.map((row) => ({ row }));
  if (execution.rankable && jev && !acting) {
    const pool = Math.min(execution.candidates.length, 120);
    yield { type: "stage", stage: "rank", detail: `Ranking ${pool} ${pool === 1 ? "candidate" : "candidates"} with ${engineName(jev.engine)}` };
    const byJev = await jevRank(request.question, execution.candidates, now, jev, signal);
    if (byJev) ranked = byJev;
  }
  if (signal?.aborted) return;

  const composed = execution.compose(ranked);
  const proposal = reading.kind
    ? proposeAction(reading.kind, composed.targets?.() ?? null, plan, now, ruleWording(plan, reading.text))
    : undefined;
  const answer = finalize(plan, request.question, composed, extra.length > 0, proposal);
  if (narrator) answer.narration = await narrator(answer, signal).catch(() => null);
  yield { type: "answer", answer };
}
