import { ravenAndroid } from "@/lib/android/bridge";

export const TOUCH_FIRST = "(pointer: coarse)";

function stopsWhenHidden(): boolean {
	return ravenAndroid() !== undefined || window.matchMedia(TOUCH_FIRST).matches;
}

export function onPageStop(run: () => void): () => void {
	const check = () => {
		if (document.visibilityState === "hidden" && stopsWhenHidden()) run();
	};
	document.addEventListener("visibilitychange", check);
	return () => document.removeEventListener("visibilitychange", check);
}
