"use client";

import * as React from "react";

type ControlsOverlay = EventTarget & { readonly visible: boolean; getTitlebarAreaRect(): DOMRect };

function controlsOverlay(): ControlsOverlay | undefined {
	if (typeof navigator === "undefined") return undefined;
	return (navigator as Navigator & { windowControlsOverlay?: ControlsOverlay }).windowControlsOverlay;
}

function subscribe(notify: () => void): () => void {
	const overlay = controlsOverlay();
	if (!overlay) return () => {};
	overlay.addEventListener("geometrychange", notify);
	return () => overlay.removeEventListener("geometrychange", notify);
}

export function titleBarInset(): number {
	const overlay = controlsOverlay();
	if (!overlay?.visible) return 0;
	return Math.max(0, Math.ceil(overlay.getTitlebarAreaRect().height));
}

export function useTitleBarInset(): number {
	return React.useSyncExternalStore(subscribe, titleBarInset, () => 0);
}

export function edgePadding(inset: number, pad: number): { top: number; right: number; bottom: number; left: number } {
	return { top: pad + inset, right: pad, bottom: pad, left: pad };
}

export function useEdgePadding(pad: number): { top: number; right: number; bottom: number; left: number } {
	const inset = useTitleBarInset();
	return React.useMemo(() => edgePadding(inset, pad), [inset, pad]);
}
