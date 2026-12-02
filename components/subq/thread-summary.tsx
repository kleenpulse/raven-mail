"use client";

import * as React from "react";
import { ChevronDown, RotateCw, Sparkles, Square, X } from "lucide-react";
import { useAccount } from "@/components/providers/account-provider";
import { AuroraSweep } from "@/components/subq/aurora-sweep";
import { SavantText, SavantWaiting } from "@/components/subq/savant-text";
import { Tip } from "@/components/ui/tooltip";
import { useSavant } from "@/hooks/use-savant";
import { cn } from "@/lib/utils";

export type ThreadSummary = ReturnType<typeof useSavant>;

export function useThreadSummary(folder: string, uid: string): ThreadSummary {
	return useSavant("/api/subq/summary", `summary:${folder}:${uid}`);
}

const CHIP =
	"inline-flex h-7 items-center gap-1.5 rounded-pill px-3 text-[12px] text-signal-ink ring-1 ring-signal/30 outline-none transition-colors hover:bg-signal-soft focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:text-signal";

export function SummaryChip({ summary, folder, uid }: { summary: ThreadSummary; folder: string; uid: string }) {
	const { savant } = useAccount().jev;
	if (!savant || summary.status !== "idle") return null;
	return (
		<Tip label="SubQ reads the conversation and writes a short summary" type="button" onClick={() => void summary.run({ folder, uid })} className={CHIP}>
			<Sparkles aria-hidden className="size-3.5 [&>path:first-child]:fill-current" />
			Summarize
		</Tip>
	);
}

const ICON = "grid size-7 place-items-center rounded-full text-ink-2 outline-none transition-colors hover:bg-signal-soft hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

export function SummaryCard({ summary, folder, uid }: { summary: ThreadSummary; folder: string; uid: string }) {
	const [open, setOpen] = React.useState(() => summary.status !== "done");
	const [seenStatus, setSeenStatus] = React.useState(summary.status);
	const bodyId = React.useId();
	if (seenStatus !== summary.status) {
		setSeenStatus(summary.status);
		if (summary.status === "idle" && !open) setOpen(true);
	}
	if (summary.status === "idle") return null;
	const streaming = summary.status === "streaming";
	const preview = summary.text.split("\n").find((line) => line.trim())?.trim();
	return (
		<section aria-label="Summary by SubQ" className="relative mt-4 rounded-[20px] bg-card-nested p-4 ring-1 ring-border dark:ring-glass-border">
			<AuroraSweep state={summary} />
			<div className="flex items-center gap-2">
				<button
					type="button"
					onClick={() => setOpen((v) => !v)}
					aria-expanded={open}
					aria-controls={bodyId}
					className="-m-1 flex min-w-0 flex-1 items-center gap-2 rounded-pill p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<Sparkles aria-hidden className="size-3.5 shrink-0 text-signal-ink dark:text-signal [&>path:first-child]:fill-current" />
					<span className="readout shrink-0 text-ink-2">Summary · SubQ</span>
					{!open &&
						(summary.status === "error" ? (
							<span className="min-w-0 truncate text-[13px] text-destructive">
								{summary.error}
							</span>
						) : (
							preview && <span className="min-w-0 truncate text-[13px] text-ink-2">{preview}</span>
						))}
					<ChevronDown aria-hidden className={cn("size-3.5 shrink-0 text-ink-2 transition-transform duration-200 motion-reduce:transition-none", !open && "-rotate-90")} />
					<span className="sr-only">{open ? "Collapse summary" : "Expand summary"}</span>
				</button>
				{!open && summary.status === "error" && (
					<span role="alert" className="sr-only">
						{summary.error}
					</span>
				)}
				<div className="flex shrink-0 items-center gap-0.5">
					{streaming ? (
						<Tip label="Stop" aria-label="Stop writing" type="button" onClick={summary.stop} className={ICON}>
							<Square aria-hidden className="size-3" />
						</Tip>
					) : (
						<Tip
							label="Summarize again"
							aria-label="Summarize again"
							type="button"
							onClick={() => {
								setOpen(true);
								void summary.run({ folder, uid });
							}}
							className={ICON}
						>
							<RotateCw aria-hidden className="size-3.5" />
						</Tip>
					)}
					<Tip label="Close summary" aria-label="Close summary" type="button" onClick={summary.reset} className={ICON}>
						<X aria-hidden className="size-3.5" />
					</Tip>
				</div>
			</div>
			<div
				id={bodyId}
				inert={!open}
				className={cn(
					"grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
					open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
				)}
			>
				<div className="min-h-0 overflow-hidden">
					<div className="pt-2">
						{streaming && !summary.text ? <SavantWaiting label="Reading the conversation…" /> : <SavantText state={summary} />}
						{summary.status === "error" && open && (
							<p role="alert" className={cn("text-[13px] text-destructive", summary.text && "mt-2")}>
								{summary.error}
							</p>
						)}
						{summary.status === "done" && <p className="mt-3 text-[11px] text-ink-3">Written by SubQ Savant from this conversation. Check anything important against the emails.</p>}
					</div>
				</div>
			</div>
		</section>
	);
}
