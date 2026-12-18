import { contextBridge, ipcRenderer } from "electron";
import { CHANNELS, type BarAction } from "./bridge";

contextBridge.exposeInMainWorld("ravenBar", {
	act(action: BarAction): void {
		ipcRenderer.send(CHANNELS.barAct, action);
	},
	hide(): void {
		ipcRenderer.send(CHANNELS.barHide);
	},
});
