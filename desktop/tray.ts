import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from "electron";
import { join } from "node:path";

/*
 * The tray icon on Windows and Linux. Clicking it shows the window; its menu
 * opens Raven, offers an update to act on, turns "keep running" on or off, checks for updates, and quits. Linux desktops
 * without AppIndicator show no icon; opening Raven again shows the window.
 */

export type TrayActions = {
	open(): void;
	keepRunning(): boolean;
	setKeepRunning(on: boolean): void;
	/** Only in builds that update (not dev or preview). */
	checkForUpdates?: () => void;
	/** "Restart to update" or the release page, when there's an update to act on. */
	update?: () => { label: string; click: () => void } | null;
	bar?: () => MenuItemConstructorOptions[];
	quit(): void;
};

export type RavenTray = { refresh(): void; destroy(): void };

export function createTray(actions: TrayActions): RavenTray {
	// tray@2x.png sits next to it and is picked up on high-DPI screens.
	const icon = nativeImage.createFromPath(join(app.getAppPath(), "tray.png"));
	const tray = new Tray(icon);
	tray.setToolTip("Raven");
	const refresh = () => {
		const update = actions.update?.() ?? null;
		tray.setContextMenu(
			Menu.buildFromTemplate([
				{ label: "Open Raven", click: actions.open },
				...(update ? [{ label: update.label, click: update.click }] : []),
				...(actions.bar?.() ?? []),
				{ type: "separator" },
				{ label: KEEP_RUNNING_LABEL, type: "checkbox", checked: actions.keepRunning(), click: (item) => actions.setKeepRunning(item.checked) },
				...(actions.checkForUpdates ? [{ label: CHECK_FOR_UPDATES_LABEL, click: actions.checkForUpdates }] : []),
				{ type: "separator" },
				{ label: "Quit Raven", click: actions.quit },
			]),
		);
	};
	tray.on("click", actions.open);
	refresh();
	return { refresh, destroy: () => tray.destroy() };
}

export const KEEP_RUNNING_LABEL = "Keep running when the window is closed";
export const CHECK_FOR_UPDATES_LABEL = "Check for updates…";
