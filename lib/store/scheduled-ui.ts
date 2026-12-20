import { create } from "zustand";

export const useScheduledUi = create<{ open: boolean }>(() => ({ open: false }));

export function showScheduled(open = true): void {
	useScheduledUi.setState({ open });
}
