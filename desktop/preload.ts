import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { AskHandoff } from "./bar";
import { CHANNELS, type MailAppStatus, type MenuAnchor, type NewMail, type NewMailbox, type TitleBarColors, type UpdateAction, type UpdateCheck, type UpdateState } from "./bridge";

/*
 * Runs sandboxed in the main window's top frame before the page. It has no
 * Node.js; it only passes a few kinds of message, and main checks each one
 * (bridge.ts). Child windows and email frames don't get it.
 */

contextBridge.exposeInMainWorld("ravenDesktop", {
	notifyNewMail(items: NewMail[], mailbox?: NewMailbox): void {
		if (mailbox) ipcRenderer.send(CHANNELS.notifyNewMail, items, mailbox);
		else ipcRenderer.send(CHANNELS.notifyNewMail, items);
	},
	newMailRead(uids: string[], account: string): void {
		ipcRenderer.send(CHANNELS.newMailRead, uids, account);
	},
	onOpen(callback: (path: string) => void): () => void {
		const listener = (_event: IpcRendererEvent, path: unknown) => {
			if (typeof path === "string") callback(path);
		};
		ipcRenderer.on(CHANNELS.open, listener);
		return () => void ipcRenderer.removeListener(CHANNELS.open, listener);
	},
	mailApp: {
		status: (): Promise<MailAppStatus> => ipcRenderer.invoke(CHANNELS.mailAppStatus),
		claim: (): Promise<MailAppStatus> => ipcRenderer.invoke(CHANNELS.mailAppClaim),
	},
	update: {
		state: (): Promise<UpdateState> => ipcRenderer.invoke(CHANNELS.updateStateGet),
		onState(callback: (state: UpdateState) => void): () => void {
			const listener = (_event: IpcRendererEvent, state: UpdateState) => callback(state);
			ipcRenderer.on(CHANNELS.updateState, listener);
			return () => void ipcRenderer.removeListener(CHANNELS.updateState, listener);
		},
		check: (): Promise<UpdateCheck> => ipcRenderer.invoke(CHANNELS.updateCheck),
		act(action: UpdateAction): void {
			ipcRenderer.send(CHANNELS.updateAct, action);
		},
	},
	ask: {
		take: (account: string): Promise<AskHandoff | null> => ipcRenderer.invoke(CHANNELS.askTake, account),
		onAsk(callback: () => void): () => void {
			const listener = () => callback();
			ipcRenderer.on(CHANNELS.ask, listener);
			return () => void ipcRenderer.removeListener(CHANNELS.ask, listener);
		},
	},
	titleBar: {
		colors(colors: TitleBarColors): void {
			ipcRenderer.send(CHANNELS.titleBarColors, colors);
		},
		menu(anchor: MenuAnchor): void {
			ipcRenderer.send(CHANNELS.titleBarMenu, anchor);
		},
	},
});
