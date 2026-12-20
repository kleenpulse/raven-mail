"use client";

import * as React from "react";
import { nearScreenEdge, swipeAxis, swipeSide, type SwipeKind, type SwipeSide } from "@/lib/mail/swipe";

const SETTLE_MS = 180;
const RESTORE_MS = 600;

type Drag = { id: number; x: number; y: number; dx: number; width: number; locked: boolean };

function reducedMotion(): boolean {
	return (
		document.documentElement.dataset.motion === "reduce" ||
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

export function useRowSwipe({
	left,
	right,
	onSwipe,
}: {
	left: SwipeKind | null;
	right: SwipeKind | null;
	onSwipe: (kind: SwipeKind) => void;
}) {
	const ref = React.useRef<HTMLDivElement>(null);
	const drag = React.useRef<Drag | null>(null);
	const swallow = React.useRef(false);
	const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
	const [side, setSide] = React.useState<SwipeSide | null>(null);
	const [armed, setArmed] = React.useState(false);

	React.useEffect(() => {
		const pending = timers.current;
		return () => pending.forEach(clearTimeout);
	}, []);

	function later(fn: () => void, ms: number) {
		timers.current.push(setTimeout(fn, ms));
	}

	function settle(x: number, done?: () => void) {
		const el = ref.current;
		if (!el) return;
		const animate = !reducedMotion();
		el.style.transition = animate ? `transform ${SETTLE_MS}ms cubic-bezier(0.2, 0, 0, 1)` : "";
		el.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
		later(
			() => {
				el.style.transition = "";
				if (!x) {
					setSide(null);
					setArmed(false);
				}
				done?.();
			},
			animate ? SETTLE_MS : 0,
		);
	}

	function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
		if (e.pointerType !== "touch" || !e.isPrimary || (!left && !right)) return;
		if (nearScreenEdge(e.clientX, window.innerWidth)) return;
		drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, width: e.currentTarget.offsetWidth, locked: false };
	}

	function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
		const d = drag.current;
		if (!d || e.pointerId !== d.id) return;
		const raw = e.clientX - d.x;
		if (!d.locked) {
			const axis = swipeAxis(raw, e.clientY - d.y);
			if (axis === "y") drag.current = null;
			if (axis !== "x") return;
			d.locked = true;
			e.currentTarget.setPointerCapture(d.id);
			e.currentTarget.style.transition = "";
		}
		const allowed = raw > 0 ? right : left;
		d.dx = allowed ? raw : 0;
		e.currentTarget.style.transform = d.dx ? `translate3d(${d.dx}px, 0, 0)` : "";
		setSide(d.dx > 0 ? "right" : d.dx < 0 ? "left" : null);
		setArmed(swipeSide(d.dx, d.width) !== null);
	}

	function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
		const d = drag.current;
		if (!d || e.pointerId !== d.id) return;
		drag.current = null;
		if (!d.locked) return;
		swallow.current = true;
		later(() => {
			swallow.current = false;
		}, 350);
		const picked = swipeSide(d.dx, d.width);
		const kind = picked === "right" ? right : picked === "left" ? left : null;
		if (!picked || !kind) {
			settle(0);
			return;
		}
		if (kind === "read" || kind === "unread") {
			settle(0);
			onSwipe(kind);
			return;
		}
		settle(picked === "right" ? d.width * 1.1 : -d.width * 1.1, () => onSwipe(kind));
		later(() => settle(0), RESTORE_MS);
	}

	function onPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
		const d = drag.current;
		if (!d || e.pointerId !== d.id) return;
		drag.current = null;
		if (d.locked) settle(0);
	}

	function onClickCapture(e: React.MouseEvent<HTMLDivElement>) {
		if (!swallow.current) return;
		swallow.current = false;
		e.preventDefault();
		e.stopPropagation();
	}

	return {
		ref,
		side,
		armed,
		handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture },
	};
}
