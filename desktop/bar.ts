import type { Rect } from "./window-state";

export const BAR_PATH = "/bar";

export const BAR_SIZE = { width: 680, height: 440 } as const;

const TOP_SHARE = 0.18;

export function barBounds(area: Rect): Rect {
	const width = Math.min(BAR_SIZE.width, area.width);
	const height = Math.min(BAR_SIZE.height, area.height);
	const x = Math.round(area.x + (area.width - width) / 2);
	const y = Math.round(area.y + Math.min((area.height - height) / 2, area.height * TOP_SHARE));
	return { x, y, width, height };
}

export function isBarUrl(url: string, appOrigin: string | null): boolean {
	if (!appOrigin) return false;
	try {
		const parsed = new URL(url);
		return parsed.origin === appOrigin && parsed.pathname === BAR_PATH && !parsed.username && !parsed.password;
	} catch {
		return false;
	}
}

export const BAR_SHORTCUTS = [
	{ id: "alt-shift-space", accelerator: "Alt+Shift+Space", keys: ["Alt", "Shift", "Space"] },
	{ id: "alt-shift-m", accelerator: "Alt+Shift+M", keys: ["Alt", "Shift", "M"] },
	{ id: "ctrl-shift-space", accelerator: "Control+Shift+Space", keys: ["Ctrl", "Shift", "Space"] },
] as const;

export type BarShortcutId = (typeof BAR_SHORTCUTS)[number]["id"] | "off";

export const DEFAULT_BAR_SHORTCUT: BarShortcutId = "alt-shift-space";

export function parseBarShortcut(value: unknown): BarShortcutId {
	if (value === "off") return "off";
	return BAR_SHORTCUTS.find((shortcut) => shortcut.id === value)?.id ?? DEFAULT_BAR_SHORTCUT;
}

export function barAccelerator(id: BarShortcutId): string | null {
	return BAR_SHORTCUTS.find((shortcut) => shortcut.id === id)?.accelerator ?? null;
}

const MAC_KEYS: Record<string, string> = { Alt: "Option", Ctrl: "Control" };

export function barShortcutLabel(id: BarShortcutId, platform: NodeJS.Platform): string | null {
	const shortcut = BAR_SHORTCUTS.find((candidate) => candidate.id === id);
	if (!shortcut) return null;
	return shortcut.keys.map((key) => (platform === "darwin" ? (MAC_KEYS[key] ?? key) : key)).join("+");
}

export type BarShortcutState = "on" | "off" | "taken";

export type BarMenuItem = {
	label: string;
	type?: "radio";
	checked?: boolean;
	click?: () => void;
	submenu?: BarMenuItem[];
};

export type BarMenuState = { shortcut: BarShortcutId; state: BarShortcutState; platform: NodeJS.Platform };

export type BarMenuActions = { open(): void; choose(id: BarShortcutId): void };

export const BAR_TAKEN_NOTE = "in use by another app";

export function barMenu(menu: BarMenuState, actions: BarMenuActions): BarMenuItem[] {
	const current = menu.state === "on" ? barShortcutLabel(menu.shortcut, menu.platform) : null;
	const choices: BarMenuItem[] = BAR_SHORTCUTS.map((shortcut) => {
		const label = barShortcutLabel(shortcut.id, menu.platform) ?? shortcut.accelerator;
		const chosen = menu.shortcut === shortcut.id;
		return {
			label: chosen && menu.state === "taken" ? `${label} (${BAR_TAKEN_NOTE})` : label,
			type: "radio",
			checked: chosen,
			click: () => actions.choose(shortcut.id),
		};
	});
	return [
		{ label: current ? `Open the Raven bar (${current})` : "Open the Raven bar", click: () => actions.open() },
		{
			label: "Raven bar shortcut",
			submenu: [...choices, { label: "Off", type: "radio", checked: menu.shortcut === "off", click: () => actions.choose("off") }],
		},
	];
}

export type BarNotice = { title: string; body: string };

export function barMenuPlace(platform: NodeJS.Platform): string {
	return platform === "darwin" ? "the Raven menu" : "Raven's File menu or its tray menu";
}

export function barNotice(shortcut: BarShortcutId, state: BarShortcutState, platform: NodeJS.Platform): BarNotice | null {
	const label = barShortcutLabel(shortcut, platform);
	if (!label || state === "off") return null;
	const place = barMenuPlace(platform);
	if (state === "on") {
		return { title: "The Raven bar is ready.", body: `Press ${label} in any app to open it. You can change it or turn it off in ${place}.` };
	}
	return { title: `Raven couldn't use ${label}.`, body: `Another app has it. Pick another shortcut for the Raven bar in ${place}.` };
}

export const ASK_TTL_MS = 30_000;

export type PendingAsk = { account: string; question: string; at: number };

export type AskHandoff = { question: string } | { account: string };

export function takeAsk(pending: PendingAsk | null, account: string, now: number): { handoff: AskHandoff | null; pending: PendingAsk | null } {
	if (!pending) return { handoff: null, pending: null };
	if (now - pending.at > ASK_TTL_MS || now < pending.at) return { handoff: null, pending: null };
	if (pending.account !== account) return { handoff: { account: pending.account }, pending };
	return { handoff: { question: pending.question }, pending: null };
}
