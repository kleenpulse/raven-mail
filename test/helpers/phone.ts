const realMatchMedia = window.matchMedia;

export function touchScreen(on: boolean): void {
	window.matchMedia = on
		? (((query: string) => ({
				matches: query.includes("(pointer: coarse)"),
				media: query,
				addEventListener() {},
				removeEventListener() {},
			})) as unknown as typeof window.matchMedia)
		: realMatchMedia;
}

export function showPage(state: DocumentVisibilityState): void {
	Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
	document.dispatchEvent(new Event("visibilitychange"));
}

export type ShellCall = { method: string; options: unknown };

export function installShell(answer: (method: string, options: unknown) => unknown = () => undefined) {
	const calls: ShellCall[] = [];
	const shell = {
		calls,
		open: null as ((data: unknown) => void) | null,
		remove: () => void delete window.Capacitor,
	};
	window.Capacitor = {
		getPlatform: () => "android",
		isPluginAvailable: () => true,
		nativePromise: async (_plugin, method, options) => {
			calls.push({ method, options });
			return answer(method, options);
		},
		addListener: (_plugin, _event, callback) => {
			shell.open = callback;
			return { remove: () => void (shell.open = null) };
		},
	};
	return shell;
}
