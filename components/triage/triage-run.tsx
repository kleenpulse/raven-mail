"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useTheme } from "next-themes";
import { Archive, Check, LoaderCircle, MailX, Star, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { EmailFrame, isDesignedEmail } from "@/components/mail/email-frame";
import { SenderAvatar } from "@/components/mail/mail-row";
import { useRemoteImagesPref } from "@/components/mail/remote-images";
import { TriageBadge } from "@/components/mail/triage";
import { useAccount } from "@/components/providers/account-provider";
import { useRunStore } from "@/components/triage/run-store";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { useBlockedSender } from "@/hooks/use-blocks";
import { useDeepTriageMap } from "@/hooks/use-deep-triage";
import { useDeferredMailAction } from "@/hooks/use-deferred-mail-action";
import { postJson } from "@/hooks/use-integrations";
import { useFolders, useMessage, useMessages, usePrefetchNeighbours, useSetFlags } from "@/hooks/use-mail";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { formatRelative } from "@/lib/format";
import { needsFlag } from "@/lib/jev/ask/needs-flag";
import { isTyping } from "@/lib/keyboard";
import type { MessagesCache } from "@/lib/mail/cache-pages";
import { resolveSpecialFolder } from "@/lib/mail/folders";
import { unsubscribeOptions } from "@/lib/mail/headers";
import { groupThreads, singleRows, type ThreadRow } from "@/lib/mail/thread";
import { usePref } from "@/lib/prefs/store";
import { qk } from "@/lib/query-keys";
import { heuristicTriage } from "@/lib/triage/heuristic";
import {
	MOVE_LABEL,
	RUN_MOVES,
	chunk,
	formatRunTime,
	planRun,
	proposeMove,
	runQueue,
	summarize,
	type Decision,
	type RunMove,
} from "@/lib/triage/run";
import { cn } from "@/lib/utils";

const CARD_ARM_MS = 200;
const SUMMARY_ARM_MS = 600;
const FINISH_ARM_MS = 1500;
const SWIPE_PX = 140;
const FLAG_UNDO_MS = 8000;

const MOVE_ICON: Record<RunMove, LucideIcon> = {
	archive: Archive,
	keep: Check,
	later: Star,
	trash: Trash2,
	unsubscribe: MailX,
};

const MOVE_KEY: Record<RunMove, string> = { archive: "E", keep: "K", later: "R", trash: "#", unsubscribe: "U" };

const EXIT: Record<RunMove, { x: number; y: number }> = {
	archive: { x: 120, y: 0 },
	unsubscribe: { x: 120, y: 0 },
	trash: { x: -120, y: 0 },
	keep: { x: 0, y: 48 },
	later: { x: 0, y: -48 },
};

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

export function TriageRun() {
	const account = useAccount();
	const startedFor = useRunStore((s) => s.account);
	const close = useRunStore((s) => s.close);
	const stale = startedFor !== null && startedFor !== account.key;

	React.useEffect(() => {
		if (stale) close();
	}, [stale, close]);

	if (startedFor !== account.key) return null;
	return <RunSession key={account.key} onClose={close} />;
}

function RunSession({ onClose }: { onClose: () => void }) {
	const account = useAccount();
	const queryClient = useQueryClient();
	const { data: folders } = useFolders();
	const inbox = (folders ? resolveSpecialFolder(folders, "\\Inbox") : null) ?? "INBOX";
	const archivePath = folders ? resolveSpecialFolder(folders, "\\Archive") : null;
	const canArchive = Boolean(archivePath) && archivePath !== inbox;
	const { data, isError } = useMessages(inbox);
	const threading = usePref("mail.threading");
	const blocked = useBlockedSender();
	const deep = useDeepTriageMap();
	const { defer } = useDeferredMailAction();
	const setFlags = useSetFlags();
	const reduced = useReducedMotion();
	const touch = useMediaQuery("(pointer: coarse)");
	const { resolvedTheme } = useTheme();
	const forceDark = usePref("mail.forceDark");
	const remote = useRemoteImagesPref() === "always";

	const [queue, setQueue] = React.useState<ThreadRow[] | null>(null);
	const [decisions, setDecisions] = React.useState<Decision[]>([]);
	const [phase, setPhase] = React.useState<"run" | "summary" | "applying">("run");
	const [elapsed, setElapsed] = React.useState(0);
	const [lastMove, setLastMove] = React.useState<RunMove>("keep");
	const startedAt = React.useRef(0);
	const armedAt = React.useRef(0);
	const summaryArm = React.useRef(SUMMARY_ARM_MS);
	const stageRef = React.useRef<HTMLDivElement>(null);

	const ready = Boolean(data && folders);
	if (!queue && ready) {
		const list = data!.messages.filter((m) => !blocked(m.from.address));
		setQueue(runQueue(threading ? groupThreads(list, account.email) : singleRows(list, account.email)));
	}

	React.useEffect(() => {
		if (!queue) return;
		startedAt.current = Date.now();
		armedAt.current = Date.now() + CARD_ARM_MS;
	}, [queue]);

	const index = decisions.length;
	const current = phase === "run" ? queue?.[index] : undefined;
	const { data: message } = useMessage(inbox, current?.latest.uid ?? null);
	usePrefetchNeighbours(inbox, [queue?.[index + 1]?.latest.uid, queue?.[index + 2]?.latest.uid]);

	const triage = React.useMemo(() => {
		if (!current) return null;
		const m = current.latest;
		return deep.get(`${m.folder}:${m.uid}`) ?? heuristicTriage({ subject: m.subject, snippet: m.preview, from: m.from.address });
	}, [current, deep]);
	const proposal = triage && current ? proposeMove(triage, { flagged: current.flagged, canArchive }) : null;
	const loaded = message && current && message.uid === current.latest.uid ? message : undefined;
	const canUnsubscribe = Boolean(loaded && unsubscribeOptions(loaded.headers)?.oneClick);

	React.useEffect(() => {
		stageRef.current?.focus({ preventScroll: true });
	}, [index, phase]);

	function allowed(move: RunMove): boolean {
		if (move === "archive") return canArchive;
		if (move === "unsubscribe") return canUnsubscribe;
		return true;
	}

	function showSummary(finished: boolean) {
		setElapsed(Date.now() - startedAt.current);
		summaryArm.current = finished ? FINISH_ARM_MS : SUMMARY_ARM_MS;
		armedAt.current = Date.now() + summaryArm.current;
		setPhase("summary");
	}

	function decide(move: RunMove) {
		if (phase !== "run" || !queue || !current || !proposal || !allowed(move) || Date.now() < armedAt.current) return;
		armedAt.current = Date.now() + CARD_ARM_MS;
		setLastMove(move);
		setDecisions([...decisions, { move, proposed: proposal.move }]);
		if (index + 1 >= queue.length) showSummary(true);
	}

	function back() {
		if (phase === "applying" || decisions.length === 0) return;
		armedAt.current = Date.now() + CARD_ARM_MS;
		setDecisions(decisions.slice(0, -1));
		setPhase("run");
	}

	function resume() {
		if (!queue) return;
		if (decisions.length >= queue.length) back();
		else {
			armedAt.current = Date.now() + CARD_ARM_MS;
			setPhase("run");
		}
	}

	function escape() {
		if (phase === "applying") return;
		if (phase === "summary") resume();
		else if (decisions.length === 0) onClose();
		else showSummary(false);
	}

	async function apply(typed = false) {
		if (phase !== "summary" || !queue) return;
		if (Date.now() < armedAt.current) {
			if (typed) armedAt.current = Date.now() + summaryArm.current;
			return;
		}
		setPhase("applying");
		const plan = planRun(queue, decisions);
		const owner = { account: account.key, email: account.email };

		const archive = { uids: [...plan.archive.uids], threadIds: [...plan.archive.threadIds] };
		let unsubscribed = 0;
		const refused: string[] = [];
		for (const u of plan.unsubscribe) {
			const ok = await postJson(account.key, "/api/mail/unsubscribe", { folder: inbox, uid: u.uid }).then(
				() => true,
				() => false,
			);
			if (!ok) {
				refused.push(u.sender);
				continue;
			}
			unsubscribed += 1;
			if (canArchive) {
				archive.uids.push(...u.uids);
				archive.threadIds.push(...u.threadIds);
			}
		}

		const lists = queryClient
			.getQueriesData<MessagesCache>({ queryKey: [...qk.messagesRoot(account.email), inbox] })
			.map(([, cached]) => cached);
		const read = needsFlag(lists, plan.read, "seen");
		const star = needsFlag(lists, plan.star, "flagged");
		const changed: { uids: string[]; back: { seen: false } | { flagged: false } }[] = [];
		let flagsFailed = false;
		for (const part of chunk(read)) {
			const ok = await setFlags.mutateAsync({ folder: inbox, uids: part, seen: true }).then(
				() => true,
				() => false,
			);
			if (ok) changed.push({ uids: part, back: { seen: false } });
			else flagsFailed = true;
		}
		for (const part of chunk(star)) {
			const ok = await setFlags.mutateAsync({ folder: inbox, uids: part, flagged: true }).then(
				() => true,
				() => false,
			);
			if (ok) changed.push({ uids: part, back: { flagged: false } });
			else flagsFailed = true;
		}

		if (archivePath && canArchive) {
			const threadIds = [...new Set(archive.threadIds)];
			for (const uids of chunk(archive.uids)) {
				defer({ kind: "archive", folder: inbox, uids, destination: archivePath, threadIds: threadIds.length ? threadIds : undefined }, { owner });
			}
		}
		const trashThreads = [...new Set(plan.trash.threadIds)];
		for (const uids of chunk(plan.trash.uids)) {
			defer({ kind: "trash", folder: inbox, uids, threadIds: trashThreads.length ? trashThreads : undefined }, { owner });
		}

		if (changed.length > 0) {
			const parts = [
				read.length > 0 && changed.some((c) => "seen" in c.back) ? `${read.length} marked as read` : "",
				star.length > 0 && changed.some((c) => "flagged" in c.back) ? `${star.length} starred` : "",
			].filter(Boolean);
			toast(parts.join(", "), {
				duration: FLAG_UNDO_MS,
				action: {
					label: "Undo",
					onClick: () => {
						for (const c of changed) setFlags.mutate({ folder: inbox, uids: c.uids, ...c.back });
					},
				},
			});
		}
		if (unsubscribed > 0) {
			toast.success(`Unsubscribed from ${unsubscribed} ${plural(unsubscribed, "sender")}`, {
				description: "Their emails can take a few days to stop.",
			});
		}
		if (refused.length > 0) {
			toast.error(`Couldn't unsubscribe from ${refused.join(", ")}`, { description: "Those emails are still in your Inbox." });
		}
		if (flagsFailed) toast.error("Some mail could not be marked. It is unchanged.");
		onClose();
	}

	function onKeyDown(e: React.KeyboardEvent) {
		if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
		const onControl = e.target instanceof Element && e.target.closest("button, a");
		const press = e.key === "Enter" || e.key === " ";
		if (phase === "summary") {
			if (e.key === "Enter" && !onControl) {
				e.preventDefault();
				void apply(true);
			}
			return;
		}
		if (phase !== "run" || !proposal) return;
		if (press) {
			if (onControl) return;
			e.preventDefault();
			decide(proposal.move);
			return;
		}
		const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
		const move = key === "#" || key === "Delete" ? "trash" : RUN_MOVES.find((m) => MOVE_KEY[m].toLowerCase() === key);
		if (move) {
			e.preventDefault();
			decide(move);
		} else if (key === "z" || key === "Backspace" || key === "ArrowLeft") {
			e.preventDefault();
			back();
		}
	}

	const total = queue?.length ?? 0;
	const summary = summarize(decisions);
	const leaving = planRun(queue ?? [], decisions).unsubscribe.map((u) => u.sender);
	const designed = loaded?.html ? isDesignedEmail(loaded.html) : false;

	return (
		<Dialog
			open
			onOpenChange={(next) => {
				if (!next) escape();
			}}
		>
			<DialogContent
				showCloseButton={false}
				initialFocus={stageRef}
				onKeyDown={onKeyDown}
				data-slot="triage-run"
				className="top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-background p-0 pt-(--safe-t) pb-(--safe-b) ring-0 sm:max-w-none"
			>
				<header className="flex h-14 shrink-0 items-center gap-4 px-4 sm:px-6">
					<DialogTitle className="font-mono text-[11px] font-normal tracking-[0.14em] text-ink-2 uppercase">Triage run</DialogTitle>
					<DialogDescription className="sr-only">
						One Inbox email at a time, with a move picked for each. Nothing changes until you apply the run.
					</DialogDescription>
					{total > 0 && (
						<>
							<div
								role="progressbar"
								aria-label="Run progress"
								aria-valuemin={0}
								aria-valuemax={total}
								aria-valuenow={index}
								className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-card-nested"
							>
								<div className="h-full rounded-full bg-signal transition-[width] duration-200" style={{ width: `${(index / total) * 100}%` }} />
							</div>
							<p className="tabular shrink-0 font-mono text-[11px] text-ink-2">
								{Math.min(index + (phase === "run" ? 1 : 0), total)} / {total}
							</p>
						</>
					)}
					<Button variant="surface" size="pill-sm" className="ml-auto shrink-0" disabled={phase === "applying"} onClick={escape}>
						{phase === "summary" ? "Back" : decisions.length > 0 ? "End run" : "Close"}
						{!touch && <Kbd>Esc</Kbd>}
					</Button>
				</header>

				<div ref={stageRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col items-center px-3 pb-4 outline-none sm:px-6">
					{!queue ? (
						<Notice title={isError ? "Couldn't load your Inbox" : "Loading your Inbox…"} busy={!isError}>
							{isError ? "Close the run and try again." : ""}
						</Notice>
					) : total === 0 ? (
						<Notice title="Inbox zero">Nothing is waiting on you.</Notice>
					) : phase !== "run" ? (
						<section aria-label="Run summary" className="m-auto w-full max-w-xl rounded-card bg-sheet p-6 ring-1 ring-border dark:bg-card-nested dark:ring-glass-border">
							<p className="font-mono text-[11px] tracking-[0.14em] text-ink-2 uppercase">{index >= total ? "Run complete" : "Run so far"}</p>
							<h2 className="mt-2 font-display text-[clamp(1.8rem,5vw,2.6rem)] leading-[1.05] tracking-[-0.02em]">
								{summary.total} {plural(summary.total, "email")} in {formatRunTime(elapsed)}
							</h2>
							<p className="mt-2 text-[13px] text-ink-2">
								About {formatRunTime(elapsed / Math.max(1, summary.total))} each. Raven picked the same move as you {summary.agreed} out of{" "}
								{summary.total} {plural(summary.total, "time")}.
							</p>
							<ul className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
								{RUN_MOVES.filter((m) => summary.byMove[m] > 0).map((m) => {
									const Icon = MOVE_ICON[m];
									return (
										<li key={m} className="flex items-center gap-2 rounded-[14px] bg-card-nested px-3 py-2 text-[13px] ring-1 ring-border dark:bg-background/40 dark:ring-glass-border">
											<Icon aria-hidden className="size-3.5 text-ink-2" />
											<span className="min-w-0 flex-1 truncate">{MOVE_LABEL[m]}</span>
											<span className="tabular font-mono text-[12px]">{summary.byMove[m]}</span>
										</li>
									);
								})}
							</ul>
							{leaving.length > 0 && (
								<p className="mt-4 text-[13px] text-ink-2">
									<span className="font-medium text-foreground">Unsubscribe from {leaving.join(", ")}.</span> This can&apos;t be undone.
								</p>
							)}
							<p className="mt-4 text-[13px] text-ink-2">
								Nothing has changed yet.
								{summary.byMove.keep + summary.byMove.later > 0 && " Emails you keep or mark Reply later will be marked as read."} Archive, Trash,
								read and star can be undone after you apply.
							</p>
							<div className="mt-5 flex flex-wrap items-center gap-2">
								<Button variant="inverse" size="pill" disabled={phase === "applying"} onClick={() => void apply()}>
									{phase === "applying" ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
									{phase === "applying" ? "Applying…" : `Apply ${summary.total} ${plural(summary.total, "move")}`}
									{phase !== "applying" && !touch && <Kbd>Enter</Kbd>}
								</Button>
								<Button variant="surface" size="pill" disabled={phase === "applying"} onClick={resume}>
									{index >= total ? "Change the last one" : "Keep going"}
								</Button>
								<Button variant="ghost" size="pill" className="ml-auto text-ink-2" disabled={phase === "applying"} onClick={onClose}>
									Drop them
								</Button>
							</div>
						</section>
					) : current && proposal && triage ? (
						<>
							<AnimatePresence mode="popLayout" initial={false} custom={lastMove}>
								<motion.article
									key={current.key}
									custom={lastMove}
									aria-label={`Email ${index + 1} of ${total}`}
									initial={reduced ? false : { opacity: 0, scale: 0.98 }}
									animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
									variants={{
										leave: (move: RunMove) => ({ opacity: 0, ...(reduced ? {} : EXIT[move]), transition: { duration: 0.16 } }),
									}}
									exit="leave"
									transition={{ type: "spring", stiffness: 420, damping: 34 }}
									drag={touch && !reduced ? "x" : false}
									dragDirectionLock
									dragSnapToOrigin
									dragElastic={0.5}
									onDragEnd={(_, info) => {
										if (info.offset.x > SWIPE_PX) decide(proposal.move);
										else if (info.offset.x < -SWIPE_PX) decide("keep");
									}}
									className="flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden rounded-card bg-sheet ring-1 ring-border dark:bg-card-nested dark:ring-glass-border"
								>
									<div className="flex shrink-0 items-start gap-3 p-4 sm:p-5">
										<SenderAvatar name={current.latest.from.name} address={current.latest.from.address} className="size-10" />
										<div className="min-w-0 flex-1">
											<p className="flex min-w-0 items-baseline gap-2 text-[13px]">
												<span className="truncate font-medium">{current.latest.from.name || current.latest.from.address}</span>
												<span className="hidden min-w-0 truncate text-ink-2 sm:inline">{current.latest.from.address}</span>
												<span className="tabular ml-auto shrink-0 font-mono text-[11px] text-ink-2">{formatRelative(current.latest.date)}</span>
											</p>
											<h2 className="mt-1 font-display text-[20px] leading-snug tracking-[-0.01em] sm:text-[22px]">
												{current.latest.subject || "(no subject)"}
											</h2>
											<div className="mt-2 flex flex-wrap items-center gap-2">
												<TriageBadge result={triage} />
												{current.members.length > 1 && (
													<span className="font-mono text-[11px] text-ink-2">{current.members.length} in this conversation</span>
												)}
												{current.unread && <span className="font-mono text-[11px] text-signal-ink dark:text-signal">Unread</span>}
											</div>
										</div>
									</div>
									<div className="auto-scroll min-h-0 flex-1 overflow-y-auto border-t border-border px-4 py-3 sm:px-5 dark:border-glass-border">
										{loaded?.html ? (
											<div className="pointer-events-none">
												<EmailFrame
													html={loaded.html}
													allowRemote={remote}
													look={{ designed, dark: resolvedTheme === "dark", forceDark }}
													title={loaded.subject}
												/>
											</div>
										) : (
											<p className="max-w-3xl text-[15px] leading-relaxed whitespace-pre-wrap text-foreground">
												{loaded?.text || current.latest.preview}
											</p>
										)}
									</div>
								</motion.article>
							</AnimatePresence>

							<div className="mt-3 w-full max-w-3xl shrink-0">
								<p aria-live="polite" className="px-1 text-[13px] text-ink-2">
									<span className="font-medium text-foreground">Raven&apos;s pick: {MOVE_LABEL[proposal.move]}.</span> {proposal.why}.
									{touch && !reduced && " Swipe right to take the pick, left to keep."}
								</p>
								<div role="group" aria-label="Moves" className="mt-2 flex flex-wrap items-center gap-2">
									{RUN_MOVES.filter(allowed).map((m) => {
										const Icon = MOVE_ICON[m];
										const picked = m === proposal.move;
										return (
											<Button
												key={m}
												variant={picked ? "inverse" : "surface"}
												size="pill"
												aria-keyshortcuts={picked ? `${MOVE_KEY[m]} Enter` : MOVE_KEY[m]}
												className={cn(m === "trash" && "hover:text-destructive")}
												onClick={() => decide(m)}
											>
												<Icon aria-hidden />
												{MOVE_LABEL[m]}
												{!touch && <Kbd>{picked ? "Enter" : MOVE_KEY[m]}</Kbd>}
											</Button>
										);
									})}
									<Button variant="ghost" size="pill" className="ml-auto text-ink-2" disabled={decisions.length === 0} onClick={back}>
										<Undo2 aria-hidden />
										Back
										{!touch && <Kbd>Z</Kbd>}
									</Button>
								</div>
							</div>
						</>
					) : null}
				</div>
			</DialogContent>
		</Dialog>
	);
}

function Notice({ title, busy = false, children }: { title: string; busy?: boolean; children: React.ReactNode }) {
	return (
		<div className="m-auto max-w-sm text-center">
			{busy && <LoaderCircle aria-hidden className="mx-auto mb-3 size-5 animate-spin text-ink-2" />}
			<h2 className="font-display text-[22px] tracking-[-0.01em]">{title}</h2>
			<p className="mt-1 text-[13px] text-ink-2">{children}</p>
		</div>
	);
}
