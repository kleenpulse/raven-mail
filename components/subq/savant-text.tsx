"use client";

import * as React from "react";
import { LoaderCircle } from "lucide-react";
import { charCount, revealChars, useReveal } from "@/components/subq/smooth-text";
import { savantBlocks, type SavantBlock, type SavantState } from "@/hooks/use-savant";
import { cn } from "@/lib/utils";

export function SavantWaiting({ label }: { label: string }) {
	return (
		<p role="status" className="flex items-center gap-2 text-[13px] text-ink-2">
			<LoaderCircle aria-hidden className="size-3.5 animate-spin" />
			{label}
		</p>
	);
}

type Placed =
	| { kind: "text" | "label"; text: string; start: number }
	| { kind: "list"; items: { text: string; start: number }[] };

function place(blocks: SavantBlock[]): { placed: Placed[]; total: number } {
	let at = 0;
	const next = (text: string) => {
		const start = at;
		at += charCount(text);
		return start;
	};
	const placed = blocks.map((block): Placed =>
		block.kind === "list" ? { kind: "list", items: block.items.map((text) => ({ text, start: next(text) })) } : { ...block, start: next(block.text) },
	);
	return { placed, total: at };
}

export function SavantText({ state, className }: { state: SavantState; className?: string }) {
	const [startFull] = React.useState(() => state.status !== "streaming");
	const { placed, total } = React.useMemo(() => place(savantBlocks(state.text)), [state.text]);
	const shown = useReveal(total, { startFull });

	const body = React.useMemo(
		() =>
			placed.map((block, i) => {
				if (block.kind === "label") {
					return (
						<p key={i} className="readout mt-1 text-ink-2">
							{revealChars(block.text, block.start, shown)}
						</p>
					);
				}
				if (block.kind === "list") {
					return (
						<ul key={i} className="flex list-disc flex-col gap-1 pl-5 marker:text-ink-3">
							{block.items.map((item, j) => (
								<li key={j} className={cn("transition-opacity duration-150", item.start >= shown && "opacity-0")}>
									{revealChars(item.text, item.start, shown)}
								</li>
							))}
						</ul>
					);
				}
				return (
					<p key={i} className="text-pretty">
						{revealChars(block.text, block.start, shown)}
					</p>
				);
			}),
		[placed, shown],
	);

	return (
		<div className={cn("flex flex-col gap-2 text-[14px] leading-relaxed text-foreground", className)} aria-busy={state.status === "streaming" || shown < total}>
			{body}
		</div>
	);
}
