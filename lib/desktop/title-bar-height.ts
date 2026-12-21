type ControlsOverlay = { readonly visible: boolean; getTitlebarAreaRect(): { height: number } };

export function titleBarHeight(): number {
	if (typeof navigator === "undefined") return 0;
	const overlay = (navigator as Navigator & { windowControlsOverlay?: ControlsOverlay }).windowControlsOverlay;
	return overlay?.visible ? overlay.getTitlebarAreaRect().height : 0;
}
