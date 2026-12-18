import { app, BrowserWindow, globalShortcut, screen, type IpcMainEvent, type WebContents } from "electron";
import { join } from "node:path";
import { BAR_PATH, BAR_SIZE, barAccelerator, barBounds, isBarUrl, type BarShortcutId, type BarShortcutState } from "./bar";
import { trustedSender } from "./bridge";

export type BarDeps = {
	origin(): string | null;
	canOpen(): boolean;
	closing(): boolean;
	background(): string;
	pinned: boolean;
};

export type RavenBar = {
	show(): boolean;
	hide(): void;
	toggle(): void;
	destroy(): void;
	from(event: Pick<IpcMainEvent, "sender" | "senderFrame">): boolean;
	owns(contents: WebContents): boolean;
	setShortcut(id: BarShortcutId): BarShortcutState;
	release(): void;
};

export function createBar(deps: BarDeps): RavenBar {
	let win: BrowserWindow | null = null;
	let registered: string | null = null;

	const live = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null);

	function make(origin: string): BrowserWindow {
		const created = new BrowserWindow({
			...BAR_SIZE,
			show: false,
			frame: false,
			resizable: false,
			movable: false,
			minimizable: false,
			maximizable: false,
			fullscreenable: false,
			skipTaskbar: true,
			alwaysOnTop: true,
			title: "Raven bar",
			backgroundColor: deps.background(),
			...(process.platform === "win32" ? { type: "toolbar" } : {}),
			webPreferences: {
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true,
				devTools: !app.isPackaged,
				spellcheck: false,
				preload: join(app.getAppPath(), "bar-preload.js"),
			},
		});
		const contents = created.webContents;
		contents.setWindowOpenHandler(() => ({ action: "deny" }));
		const guard = (event: { preventDefault(): void }, url: string) => {
			if (!isBarUrl(url, deps.origin())) event.preventDefault();
		};
		contents.on("will-navigate", (event, url) => guard(event, url));
		contents.on("will-redirect", (event, url) => guard(event, url));
		created.on("blur", () => {
			if (!deps.pinned && !created.isDestroyed()) created.hide();
		});
		created.on("close", (event) => {
			if (deps.closing()) return;
			event.preventDefault();
			created.hide();
		});
		created.on("closed", () => {
			if (win === created) win = null;
		});
		void created.loadURL(`${origin}${BAR_PATH}`);
		return created;
	}

	function show(): boolean {
		const origin = deps.origin();
		if (!origin || !deps.canOpen()) return false;
		const target = live() ?? make(origin);
		win = target;
		target.setBounds(barBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea));
		target.show();
		target.focus();
		return true;
	}

	function hide(): void {
		if (!deps.pinned) live()?.hide();
	}

	function toggle(): void {
		const current = live();
		if (current && current.isVisible() && current.isFocused()) hide();
		else show();
	}

	function destroy(): void {
		live()?.destroy();
		win = null;
	}

	function from(event: Pick<IpcMainEvent, "sender" | "senderFrame">): boolean {
		const current = live();
		if (!current || event.sender !== current.webContents) return false;
		const frame = event.senderFrame;
		const origin = deps.origin();
		if (!frame || !isBarUrl(frame.url, origin)) return false;
		return trustedSender({ origin: frame.origin, isTop: frame.parent === null }, origin);
	}

	function owns(contents: WebContents): boolean {
		return live()?.webContents === contents;
	}

	function release(): void {
		if (registered) globalShortcut.unregister(registered);
		registered = null;
	}

	function setShortcut(id: BarShortcutId): BarShortcutState {
		release();
		const accelerator = barAccelerator(id);
		if (!accelerator) return "off";
		let ok = false;
		try {
			ok = globalShortcut.register(accelerator, toggle);
		} catch {
			ok = false;
		}
		if (!ok) return "taken";
		registered = accelerator;
		return "on";
	}

	return { show, hide, toggle, destroy, from, owns, setShortcut, release };
}
