import { ravenAndroid, type AndroidInfo, type AndroidNotices } from "@/lib/android/bridge";

let info: AndroidInfo | null = null;
let asked = false;
let watching = false;
const listeners = new Set<() => void>();

function emit(): void {
	for (const listener of [...listeners]) listener();
}

function set(next: AndroidInfo | null): void {
	if (next?.bridge === info?.bridge && next?.version === info?.version && next?.notices === info?.notices) return;
	info = next;
	emit();
}

export function refreshAndroid(): void {
	const android = ravenAndroid();
	if (!android) return;
	void android.info().then(set);
}

function onVisible(): void {
	if (document.visibilityState === "visible") refreshAndroid();
}

export function subscribeAndroid(listener: () => void): () => void {
	listeners.add(listener);
	if (!asked) {
		asked = true;
		refreshAndroid();
	}
	if (!watching && typeof document !== "undefined") {
		watching = true;
		document.addEventListener("visibilitychange", onVisible);
	}
	return () => {
		listeners.delete(listener);
	};
}

export function androidInfo(): AndroidInfo | null {
	return info;
}

export function noAndroid(): null {
	return null;
}

export async function askAndroidNotices(): Promise<AndroidNotices> {
	const android = ravenAndroid();
	if (!android) return "denied";
	const notices = await android.askNotices();
	if (info) set({ ...info, notices });
	else refreshAndroid();
	return notices;
}

export function resetAndroidState(): void {
	info = null;
	asked = false;
	emit();
}
