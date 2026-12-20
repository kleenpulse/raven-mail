"use client";

import * as React from "react";
import { CalendarClock, Clock, FilePen, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SEND_LATER_IF_CLOSED, SEND_LATER_PROMISE, SendAtDialog } from "@/components/mail/send-later";
import { needsYou, SEND_LATER, useScheduled, useScheduledActions, useScheduledRunner } from "@/hooks/use-scheduled";
import type { ScheduledView } from "@/lib/scheduled/types";
import { problemText, sendAtLabelWithZone } from "@/lib/scheduled/when";
import { showScheduled, useScheduledUi } from "@/lib/store/scheduled-ui";
import { cn } from "@/lib/utils";

function whenLine(item: ScheduledView): string {
	const when = sendAtLabelWithZone(item.dueAt);
	if (item.state === "waiting") return `Sends ${when}`;
	if (item.state === "sending") return `Due ${when}`;
	return `Was due ${when}`;
}

function Row({ item, onMove }: { item: ScheduledView; onMove: (item: ScheduledView) => void }) {
	const { sendNow, toDrafts, remove } = useScheduledActions();
	const [busy, setBusy] = React.useState(false);
	const [confirming, setConfirming] = React.useState(false);
	const problem = problemText(item);
	const locked = busy || item.state === "sending";
	const readable = item.state !== "unreadable";

	const act = async (action: () => Promise<boolean>) => {
		setBusy(true);
		try {
			await action();
		} finally {
			setBusy(false);
		}
	};

	return (
		<li className="rounded-[16px] bg-card-nested px-3 py-2.5">
			<p className="truncate text-[13px] font-medium">{readable ? item.subject || "(no subject)" : "A message Raven can't read"}</p>
			<p className="truncate text-[12px] text-ink-2">
				{readable && `To ${item.to || "no one"} · `}
				{whenLine(item)}
				{item.files > 0 && ` · ${item.files} ${item.files === 1 ? "file" : "files"}`}
			</p>
			{problem && (
				<p role={needsYou(item) ? "alert" : "status"} className={cn("mt-1 text-[12px]", needsYou(item) ? "text-critical" : "text-ink-2")}>
					{problem}
				</p>
			)}
			{item.state !== "sending" && (
				<div className="mt-2 flex flex-wrap items-center gap-1.5">
					{readable && (
						<>
							<Button variant="surface" size="pill-sm" disabled={locked} onClick={() => void act(() => sendNow(item))}>
								<Send />
								{item.problem === "unsure" ? "Send again" : "Send now"}
							</Button>
							<Button variant="surface" size="pill-sm" disabled={locked} onClick={() => onMove(item)}>
								<CalendarClock />
								New time
							</Button>
							<Button variant="surface" size="pill-sm" disabled={locked} onClick={() => void act(() => toDrafts(item, { open: true }).then((ok) => (ok && showScheduled(false), ok)))}>
								<FilePen />
								Edit
							</Button>
						</>
					)}
					{confirming ? (
						<Button variant="destructive" size="pill-sm" disabled={locked} onClick={() => void act(() => remove(item))} onBlur={() => setConfirming(false)}>
							<Trash2 />
							Delete for good
						</Button>
					) : (
						<Button variant="ghost" size="pill-sm" disabled={locked} className="text-ink-2 hover:text-destructive" onClick={() => setConfirming(true)}>
							<Trash2 />
							Delete
						</Button>
					)}
				</div>
			)}
		</li>
	);
}

function ScheduledDialog() {
	const open = useScheduledUi((s) => s.open);
	const { data: items = [], isError, refetch } = useScheduled();
	const { reschedule } = useScheduledActions();
	const [moving, setMoving] = React.useState<ScheduledView | null>(null);

	React.useEffect(() => {
		if (open) void refetch();
	}, [open, refetch]);

	return (
		<>
			<Dialog open={open} onOpenChange={showScheduled}>
				<DialogContent className="rounded-[24px] p-5 sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>Scheduled messages</DialogTitle>
						<DialogDescription>
							{SEND_LATER_PROMISE} {SEND_LATER_IF_CLOSED}
						</DialogDescription>
					</DialogHeader>
					{isError ? (
						<p role="alert" className="text-[13px] text-critical">
							Raven could not load the scheduled messages. They are still saved on this computer.
						</p>
					) : items.length === 0 ? (
						<p className="text-[13px] text-ink-2">Nothing is scheduled. To schedule a message, use the clock next to Send.</p>
					) : (
						<ul className="-mr-2 max-h-[55vh] space-y-2 overflow-y-auto pr-2">
							{items.map((item) => (
								<Row key={item.id} item={item} onMove={setMoving} />
							))}
						</ul>
					)}
				</DialogContent>
			</Dialog>
			<SendAtDialog
				open={moving !== null}
				onOpenChange={(next) => !next && setMoving(null)}
				title="New time"
				confirm="Move"
				onPick={(at) => {
					if (moving) void reschedule(moving, at);
				}}
			/>
		</>
	);
}

export function ScheduledRunner() {
	useScheduledRunner();
	return null;
}

export function ScheduledMount() {
	if (!SEND_LATER) return null;
	return (
		<>
			<ScheduledRunner />
			<ScheduledDialog />
		</>
	);
}

export function ScheduledRailButton({ className, children }: { className?: string; children?: React.ReactNode }) {
	const { data: items = [] } = useScheduled();
	if (!SEND_LATER || items.length === 0) return null;
	const attention = items.filter(needsYou).length;
	const label = attention ? `Scheduled: ${attention} not sent` : `Scheduled: ${items.length}`;
	return (
		<button type="button" aria-label={label} title={label} onClick={() => showScheduled()} className={cn("relative", className)}>
			<Clock />
			{children}
			<span
				aria-hidden
				className={cn(
					"absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full px-1 font-mono text-[10px] leading-4 tabular",
					attention ? "bg-critical text-white" : "bg-signal-soft text-signal-ink dark:text-signal",
				)}
			>
				{attention || items.length}
			</span>
		</button>
	);
}
