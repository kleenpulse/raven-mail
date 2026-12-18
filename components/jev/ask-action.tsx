"use client";

import * as React from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ListFilter, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { offerConfirm } from "@/components/jev/ask-confirm";
import { useAskStore, type AskTurn } from "@/components/jev/ask-store";
import { useAccount } from "@/components/providers/account-provider";
import { Button } from "@/components/ui/button";
import { useDeferredMailAction } from "@/hooks/use-deferred-mail-action";
import { useFolders, useSetFlags } from "@/hooks/use-mail";
import { useNow } from "@/hooks/use-now";
import { actionDone, actionPhrase } from "@/lib/jev/ask/command";
import { formatAge, mailLink, plural } from "@/lib/jev/ask/format";
import { needsFlag } from "@/lib/jev/ask/needs-flag";
import type { AskAction } from "@/lib/jev/ask/types";
import type { MessagesCache } from "@/lib/mail/cache-pages";
import { resolveSpecialFolder } from "@/lib/mail/folders";
import { qk } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

const SHOWN = 5;
const STALE_MS = 15 * 60_000;
const FRESH_MS = 60_000;
const ARM_MS = 400;
const FLAG_UNDO_MS = 8000;

const rowKey = (ref: { folder: string; uid: string }) => `${ref.folder}:${ref.uid}`;

function emails(n: number): string {
	return `${n} ${plural(n, "email")}`;
}

export function AskActionPanel({
	turn,
	action,
	onAsk,
	onNavigate,
}: {
	turn: AskTurn;
	action: AskAction;
	onAsk: (question: string) => void;
	onNavigate: () => void;
}) {
	const account = useAccount();
	const queryClient = useQueryClient();
	const update = useAskStore((s) => s.update);
	const requestFocus = useAskStore((s) => s.requestFocus);
	const { defer } = useDeferredMailAction();
	const setFlags = useSetFlags();
	const newest = useAskStore((s) => s.turns[s.turns.length - 1]?.id === turn.id);
	const { data: folders, isPending: foldersPending } = useFolders();
	const now = useNow();
	const [left, setLeft] = React.useState<ReadonlySet<string>>(() => new Set());
	const [showAll, setShowAll] = React.useState(false);
	const [busy, setBusy] = React.useState(false);
	const confirmRef = React.useRef<HTMLButtonElement>(null);
	const armedAt = React.useRef(0);

	const { kind, targets, total } = action;
	const acted = turn.acted;
	const foreign = turn.owner?.account !== account.key;
	const stale = now !== null && now - turn.at > STALE_MS;
	const picked = targets.filter((t) => !left.has(rowKey(t)));
	const open = !acted && !foreign && !stale;

	const loading = kind === "archive" && !folders && foldersPending;

	React.useEffect(() => {
		if (Date.now() - turn.at > FRESH_MS) return;
		const active = document.activeElement;
		if (!active || active === document.body) confirmRef.current?.focus({ preventScroll: true });
	}, [turn.at]);

	const fromInput = React.useEffectEvent(() => void confirm(true));
	React.useEffect(() => {
		if (!open) return;
		armedAt.current = Date.now() + ARM_MS;
		return offerConfirm(turn.id, () => fromInput());
	}, [open, turn.id]);

	function toggle(key: string) {
		setLeft((prev) => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
	}

	async function confirm(typing = false) {
		const owner = turn.owner;
		if (!open || !owner || busy || loading || picked.length === 0) return;
		if (Date.now() < armedAt.current) {
			if (typing) armedAt.current = Date.now() + ARM_MS;
			return;
		}
		const groups = new Map<string, string[]>();
		for (const t of picked) groups.set(t.folder, [...(groups.get(t.folder) ?? []), t.uid]);
		const reopen = () => update(turn.id, { acted: undefined });

		if (kind === "archive" || kind === "trash") {
			const destination = kind === "archive" ? (folders ? resolveSpecialFolder(folders, "\\Archive") : null) : undefined;
			if (destination === null) {
				toast.error("No Archive folder");
				return;
			}
			let count = 0;
			for (const [folder, uids] of groups) {
				if (folder === destination) continue;
				if (defer({ kind, folder, uids, destination }, { owner, onUndo: reopen })) count += uids.length;
			}
			if (count > 0) {
				update(turn.id, { acted: { kind, count } });
				if (!typing) requestFocus();
			}
			return;
		}

		const flag = kind === "read" ? "seen" : "flagged";
		const changed: { folder: string; uids: string[] }[] = [];
		let failed = false;
		setBusy(true);
		for (const [folder, uids] of groups) {
			const lists = queryClient
				.getQueriesData<MessagesCache>({ queryKey: [...qk.messagesRoot(owner.email), folder] })
				.map(([, data]) => data);
			const todo = needsFlag(lists, uids, flag);
			if (todo.length === 0) continue;
			const patch = flag === "seen" ? { seen: true } : { flagged: true };
			const ok = await setFlags.mutateAsync({ folder, uids: todo, ...patch }).then(
				() => true,
				() => false,
			);
			if (!ok) {
				failed = true;
				break;
			}
			changed.push({ folder, uids: todo });
		}
		setBusy(false);
		const count = changed.reduce((n, c) => n + c.uids.length, 0);
		if (count === 0) {
			if (!failed) update(turn.id, { acted: { kind, count: 0 } });
			return;
		}
		update(turn.id, { acted: { kind, count } });
		if (!typing) requestFocus();
		toast(actionDone(kind, emails(count)), {
			duration: FLAG_UNDO_MS,
			action: {
				label: "Undo",
				onClick: () => {
					const back = flag === "seen" ? { seen: false } : { flagged: false };
					for (const c of changed) setFlags.mutate({ folder: c.folder, uids: c.uids, ...back });
					reopen();
				},
			},
		});
	}

	const rule = action.ruleWording ? (
		<Link
			href={`/settings?${new URLSearchParams({ s: "rules", rule: action.ruleWording, action: kind })}`}
			onClick={onNavigate}
			className="inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[12px] text-signal-ink hover:bg-signal-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-signal"
		>
			<ListFilter className="size-3.5" />
			Make this a rule
		</Link>
	) : null;

	if (!open) {
		return (
			<div
				data-slot="ask-action"
				className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-card-nested px-3 py-2.5 ring-1 ring-border dark:ring-glass-border"
			>
				{acted ? (
					<p className="flex items-center gap-2 text-[13px]">
						<span className="grid size-4 shrink-0 place-items-center rounded-full bg-signal text-white dark:text-inverse-foreground">
							<Check className="size-2.5" strokeWidth={3} />
						</span>
						{acted.count > 0 ? actionDone(acted.kind, emails(acted.count)) : "Nothing needed changing."}
					</p>
				) : (
					<p className="text-[13px] text-ink-2">
						{foreign ? "This list is from another mailbox." : "This list is from earlier, so it may be out of date."}
					</p>
				)}
				<div className="flex items-center gap-1">
					{!acted && !foreign && (
						<Button variant="surface" size="pill-sm" onClick={() => onAsk(turn.question)}>
							Ask again
						</Button>
					)}
					{acted && rule}
				</div>
			</div>
		);
	}

	const visible = showAll ? targets : targets.slice(0, SHOWN);
	const matched = total > targets.length ? `first ${targets.length} of ${total} matches` : `${targets.length} ${plural(targets.length, "match", "matches")}`;

	return (
		<div data-slot="ask-action" className="mt-3 rounded-[16px] bg-card-nested p-3 ring-1 ring-border dark:ring-glass-border">
			<p className="font-mono text-[11px] tracking-[0.08em] text-ink-2 uppercase">
				{picked.length} selected · {matched}
			</p>
			<ul className={cn("mt-2 -mx-1 space-y-0.5", showAll && "max-h-64 overflow-y-auto")}>
				{visible.map((t) => {
					const key = rowKey(t);
					const out = left.has(key);
					return (
						<li key={key} className="flex items-center gap-2 rounded-[12px] px-2 py-1.5 hover:bg-popover/60">
							<Link
								href={mailLink(t)}
								onClick={onNavigate}
								className={cn(
									"flex min-w-0 flex-1 items-baseline gap-2 rounded-[8px] text-[13px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
									out && "line-through opacity-50",
								)}
							>
								<span className="max-w-[40%] shrink-0 truncate font-medium">{t.from.name}</span>
								<span className="min-w-0 truncate text-ink-2">{t.subject}</span>
							</Link>
							<span className="tabular shrink-0 font-mono text-[11px] text-ink-2">{formatAge(t.ageHours)}</span>
							<button
								type="button"
								aria-pressed={out}
								aria-label={out ? `Put back “${t.subject}”` : `Leave out “${t.subject}”`}
								onClick={() => toggle(key)}
								className="grid size-6 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-popover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							>
								{out ? <Undo2 className="size-3.5" /> : <X className="size-3.5" />}
							</button>
						</li>
					);
				})}
			</ul>
			{targets.length > SHOWN && (
				<button
					type="button"
					onClick={() => setShowAll((v) => !v)}
					className="mt-1 rounded-pill px-2 py-1 text-[12px] text-signal-ink hover:bg-signal-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-signal"
				>
					{showAll ? "Show fewer" : `Show all ${targets.length}`}
				</button>
			)}
			<div className="mt-3 flex flex-wrap items-center gap-2">
				<Button ref={confirmRef} variant="inverse" size="pill-sm" disabled={busy || loading || picked.length === 0} onClick={() => void confirm()}>
					{actionPhrase(kind, String(picked.length))}
				</Button>
				<span className="text-[12px] text-ink-2">
					{loading ? "Finding your Archive folder…" : newest ? "Press Enter in the Ask box to confirm. You can undo it." : "You can undo it."}
				</span>
				<span className="ml-auto">{rule}</span>
			</div>
		</div>
	);
}
