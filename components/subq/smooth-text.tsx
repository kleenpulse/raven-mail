"use client";

import * as React from "react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { cn } from "@/lib/utils";

const TYPE_CPS = 70;
const CATCH_UP_PER_S = 2.5;

export function charCount(text: string): number {
	return Array.from(text).length;
}

export function nextReveal(current: number, total: number, dtSeconds: number): number {
	const backlog = total - current;
	if (backlog <= 0) return total;
	const rate = Math.max(TYPE_CPS, backlog * CATCH_UP_PER_S);
	return Math.min(total, current + rate * dtSeconds);
}

export function useReveal(total: number, { startFull = false }: { startFull?: boolean } = {}): number {
	const reduced = useReducedMotion();
	const [shown, setShown] = React.useState(() => (startFull ? total : 0));
	const position = React.useRef(startFull ? total : 0);

	React.useEffect(() => {
		if (reduced || position.current >= total) return;
		let frame = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			position.current = nextReveal(position.current, total, dt);
			setShown(Math.floor(position.current));
			if (position.current < total) frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [total, reduced]);

	return reduced ? total : Math.min(shown, total);
}

export function revealChars(text: string, from: number, shown: number): React.ReactNode[] {
	return Array.from(text).map((ch, i) => (
		<span key={i} className={cn("reveal-char", from + i < shown && "is-shown")}>
			{ch}
		</span>
	));
}

export function SmoothPlainText({ text, startFull, className }: { text: string; startFull?: boolean; className?: string }) {
	const shown = useReveal(charCount(text), { startFull });
	const body = React.useMemo(() => revealChars(text, 0, shown), [text, shown]);
	return <p className={cn("whitespace-pre-wrap", className)}>{body}</p>;
}
