"use client";

import * as React from "react";
import { ArrowDownToLine, RotateCw, Sparkles, Square } from "lucide-react";
import { useAccount } from "@/components/providers/account-provider";
import { AuroraSweep } from "@/components/subq/aurora-sweep";
import { SavantWaiting } from "@/components/subq/savant-text";
import { SmoothPlainText } from "@/components/subq/smooth-text";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useSavant } from "@/hooks/use-savant";
import type { DraftTone } from "@/lib/subq/writing";

const TONES: { id: DraftTone; label: string }[] = [
	{ id: "short", label: "Short" },
	{ id: "friendly", label: "Friendly" },
	{ id: "formal", label: "Formal" },
];

export function DraftAssist({ source, onInsert }: { source: { folder: string; uid: string } | undefined; onInsert: (text: string) => void }) {
	const { savant } = useAccount().jev;
	const draft = useSavant("/api/subq/draft");
	const [open, setOpen] = React.useState(false);
	const [tone, setTone] = React.useState<DraftTone>("friendly");
	const [notes, setNotes] = React.useState("");
	const notesId = React.useId();
	if (!savant || !source) return null;

	const streaming = draft.status === "streaming";
	const write = () => void draft.run({ folder: source.folder, uid: source.uid, tone, notes });

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				render={
					<Button variant="ghost" size="pill-sm" className="text-signal-ink max-sm:w-8 max-sm:px-0 sm:ml-1 dark:text-signal" aria-label="Draft a reply with SubQ">
						<Sparkles className="[&>path:first-child]:fill-current" />
						<span className="hidden sm:inline">Draft</span>
					</Button>
				}
			/>
			<PopoverContent side="top" align="start" sideOffset={10} className="w-[min(26rem,calc(100vw-2rem))] gap-3 rounded-[20px] p-4">
				<div className="flex items-center gap-2">
					<Sparkles aria-hidden className="size-3.5 text-signal-ink dark:text-signal [&>path:first-child]:fill-current" />
					<p className="readout text-ink-2">Draft a reply · SubQ</p>
				</div>
				<ToggleGroup
					aria-label="Tone"
					value={[tone]}
					onValueChange={(next) => next[0] && setTone(next[0] as DraftTone)}
					variant="pill"
					size="pill"
					spacing={0}
					className="rounded-pill bg-sheet p-1 ring-1 ring-border dark:bg-background/40 dark:ring-glass-border"
				>
					{TONES.map((t) => (
						<ToggleGroupItem key={t.id} value={t.id} className="h-7 rounded-pill px-3 text-[12px]">
							{t.label}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				<label htmlFor={notesId} className="sr-only">
					What should the reply say?
				</label>
				<Textarea
					id={notesId}
					value={notes}
					maxLength={500}
					onChange={(e) => setNotes(e.target.value)}
					placeholder="Optional: what should it say? e.g. yes, but next week"
					className="min-h-16 rounded-[14px] text-[13px]"
				/>
				{draft.status !== "idle" && (
					<div className="relative max-h-64 overflow-y-auto rounded-[14px] bg-card-nested p-3 ring-1 ring-border dark:ring-glass-border" aria-live="polite" aria-busy={streaming}>
						<AuroraSweep state={draft} />
						{streaming && !draft.text ? (
							<SavantWaiting label="Reading the conversation…" />
						) : (
							<SmoothPlainText text={draft.text} startFull={draft.status !== "streaming"} className="text-[13px] leading-relaxed text-foreground" />
						)}
						{draft.status === "error" && (
							<p role="alert" className="mt-2 text-[12px] text-destructive">
								{draft.error}
							</p>
						)}
					</div>
				)}
				<div className="flex items-center gap-2">
					{streaming ? (
						<Button variant="surface" size="pill-sm" onClick={draft.stop}>
							<Square />
							Stop
						</Button>
					) : (
						<Button variant={draft.status === "done" ? "surface" : "default"} size="pill-sm" onClick={write}>
							{draft.status === "idle" ? <Sparkles /> : <RotateCw />}
							{draft.status === "idle" ? "Write draft" : "Try again"}
						</Button>
					)}
					{draft.status === "done" && draft.text && (
						<Button
							size="pill-sm"
							onClick={() => {
								onInsert(draft.text);
								draft.reset();
								setOpen(false);
							}}
						>
							<ArrowDownToLine />
							Insert
						</Button>
					)}
				</div>
				<p className="text-[11px] text-ink-3">SubQ Savant writes from this conversation with your own key. Read it before you send.</p>
			</PopoverContent>
		</Popover>
	);
}
