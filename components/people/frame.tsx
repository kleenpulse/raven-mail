"use client";

import type * as React from "react";
import { LayoutScroll } from "@/components/ui/layout-scroll";

export function PeopleFrame({ header, children }: { header: React.ReactNode; children: React.ReactNode }) {
	return (
		<LayoutScroll className="h-full overflow-y-auto">
			<div className="mx-auto max-w-[1240px] px-5 pt-6 pb-8 md:px-8">{header}</div>
			<div className="min-h-[70%] rounded-t-frame bg-sheet pb-28 dark:border-t dark:border-glass-border">
				<div className="mx-auto max-w-[1240px] px-5 py-6 md:px-8 md:py-8">{children}</div>
			</div>
		</LayoutScroll>
	);
}

export function Tile({ label, note, children }: { label: string; note?: React.ReactNode; children: React.ReactNode }) {
	return (
		<div className="rounded-card bg-sheet p-4 ring-1 ring-border dark:bg-card-nested dark:ring-glass-border">
			<p className="readout">{label}</p>
			<div className="mt-2 font-display text-kpi-sm">{children}</div>
			{note && <p className="mt-1.5 text-[12px] leading-snug text-ink-2">{note}</p>}
		</div>
	);
}
