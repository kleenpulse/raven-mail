"use client";

import * as React from "react";
import { PULL_TRIGGER, pullDistance } from "@/lib/mail/swipe";

const REST = 14;
const MIN_SPIN_MS = 500;

export function usePullRefresh(onRefresh: () => Promise<unknown>) {
	const indicator = React.useRef<HTMLDivElement>(null);
	const start = React.useRef<{ x: number; y: number } | null>(null);
	const dist = React.useRef(0);
	const [refreshing, setRefreshing] = React.useState(false);

	function paint(px: number, animate: boolean) {
		const el = indicator.current;
		if (!el) return;
		el.style.transition = animate ? "transform 200ms cubic-bezier(0.2, 0, 0, 1), opacity 200ms linear" : "";
		el.style.opacity = String(Math.min(1, px / 40));
		el.style.transform = `translate3d(0, ${px - 44}px, 0) rotate(${px * 3}deg)`;
	}

	function onTouchStart(e: React.TouchEvent<HTMLDivElement>) {
		const t = e.touches[0];
		if (refreshing || e.touches.length !== 1 || !t || e.currentTarget.scrollTop > 0) {
			start.current = null;
			return;
		}
		start.current = { x: t.clientX, y: t.clientY };
		dist.current = 0;
	}

	function onTouchMove(e: React.TouchEvent<HTMLDivElement>) {
		const from = start.current;
		const t = e.touches[0];
		if (!from || !t) return;
		const dy = t.clientY - from.y;
		if (e.currentTarget.scrollTop > 0 || dy < 0 || Math.abs(t.clientX - from.x) > Math.abs(dy)) {
			if (dist.current) paint(0, true);
			dist.current = 0;
			if (dy < 0) start.current = null;
			return;
		}
		dist.current = pullDistance(dy);
		paint(dist.current, false);
	}

	function onTouchEnd() {
		if (!start.current) return;
		start.current = null;
		const pulled = dist.current;
		dist.current = 0;
		if (pulled < PULL_TRIGGER) {
			paint(0, true);
			return;
		}
		paint(REST + 44, true);
		setRefreshing(true);
		const began = Date.now();
		void onRefresh()
			.catch(() => undefined)
			.then(() => new Promise((resolve) => setTimeout(resolve, Math.max(0, MIN_SPIN_MS - (Date.now() - began)))))
			.then(() => {
				setRefreshing(false);
				paint(0, true);
			});
	}

	return {
		indicator,
		refreshing,
		handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd },
	};
}
