export type BarPage = "mail" | "overview" | "people";

export type BarAction =
	| { kind: "open" }
	| { kind: "page"; account: string; page: BarPage }
	| { kind: "message"; account: string; folder: string; uid: string }
	| { kind: "search"; account: string; query: string }
	| { kind: "person"; account: string; address: string }
	| { kind: "compose"; account: string; to?: string }
	| { kind: "ask"; account: string; question: string };

export type RavenBarBridge = {
	act(action: BarAction): void;
	hide(): void;
};

declare global {
	interface Window {
		ravenBar?: RavenBarBridge;
	}
}

export function ravenBar(): RavenBarBridge | undefined {
	return typeof window === "undefined" ? undefined : window.ravenBar;
}
