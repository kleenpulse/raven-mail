type ControlsOverlay = EventTarget & { readonly visible: boolean; getTitlebarAreaRect(): { height: number } };

function controlsOverlay(): ControlsOverlay | undefined {
	if (typeof navigator === "undefined") return undefined;
	return (navigator as Navigator & { windowControlsOverlay?: ControlsOverlay }).windowControlsOverlay;
}

export function titleBarHeight(): number {
	const overlay = controlsOverlay();
	return overlay?.visible ? overlay.getTitlebarAreaRect().height : 0;
}

export function onTitleBarChange(listener: () => void): () => void {
	const overlay = controlsOverlay();
	if (!overlay) return () => {};
	overlay.addEventListener("geometrychange", listener);
	return () => overlay.removeEventListener("geometrychange", listener);
}
