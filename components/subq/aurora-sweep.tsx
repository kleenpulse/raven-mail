"use client";

import * as React from "react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import type { SavantState } from "@/hooks/use-savant";

export function isTyping(state: Pick<SavantState, "status" | "text">): boolean {
	return state.status === "streaming" && state.text.trim().length > 0;
}

export function useFirstCharacter(state: Pick<SavantState, "status" | "text">): number {
	const typing = isTyping(state);
	const [seen, setSeen] = React.useState(typing);
	const [runs, setRuns] = React.useState(0);
	if (seen !== typing) {
		setSeen(typing);
		if (typing) setRuns(runs + 1);
	}
	return runs;
}

function AuroraFilters({ id }: { id: string }) {
	return (
		<svg aria-hidden width="0" height="0" className="aurora-sweep-defs">
			<filter id={`${id}-warp`} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
				<feTurbulence type="fractalNoise" baseFrequency="0.011 0.038" numOctaves={2} seed={11} result="noise">
					<animate attributeName="baseFrequency" dur="1.8s" values="0.011 0.038;0.014 0.05;0.011 0.038" repeatCount="indefinite" />
				</feTurbulence>
				<feDisplacementMap in="SourceGraphic" in2="noise" scale={38} xChannelSelector="R" yChannelSelector="G" />
			</filter>
			<filter id={`${id}-ribbon`} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
				<feTurbulence type="fractalNoise" baseFrequency="0.0035 0.009" numOctaves={2} seed={4} result="noise" />
				<feDisplacementMap in="SourceGraphic" in2="noise" scale={140} xChannelSelector="R" yChannelSelector="G" />
				<feGaussianBlur stdDeviation={10} />
			</filter>
		</svg>
	);
}

export function AuroraSweep({ state }: { state: Pick<SavantState, "status" | "text"> }) {
	const runs = useFirstCharacter(state);
	const [ended, setEnded] = React.useState(0);
	const reduced = useReducedMotion();
	const id = `aurora${React.useId().replace(/[^\w-]/g, "")}`;
	if (reduced || runs === ended) return null;
	return (
		<div aria-hidden className="aurora-sweep" data-testid="aurora-sweep">
			<AuroraFilters id={id} />
			<div
				key={runs}
				className="aurora-sweep-band"
				onAnimationEnd={(e) => {
					if (e.target === e.currentTarget) setEnded(runs);
				}}
			>
				<div className="aurora-sweep-veil" style={{ backdropFilter: `url(#${id}-warp) blur(1.2px)` }} />
				<div className="aurora-sweep-glow" style={{ filter: `url(#${id}-ribbon)` }} />
			</div>
		</div>
	);
}
