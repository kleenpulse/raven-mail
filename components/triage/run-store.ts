"use client";

import { create } from "zustand";

type RunState = {
	account: string | null;
	start: (account: string) => void;
	close: () => void;
};

export const useRunStore = create<RunState>((set) => ({
	account: null,
	start: (account) => set({ account }),
	close: () => set({ account: null }),
}));
