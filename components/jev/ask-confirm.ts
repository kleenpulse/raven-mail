import type * as React from "react";
import { useAskStore } from "@/components/jev/ask-store";

const waiting = new Map<string, () => void>();

export function offerConfirm(turnId: string, confirm: () => void): () => void {
	waiting.set(turnId, confirm);
	return () => {
		if (waiting.get(turnId) === confirm) waiting.delete(turnId);
	};
}

export function confirmOnEnter(e: React.KeyboardEvent<HTMLInputElement>): boolean {
	if (e.key !== "Enter" || e.currentTarget.value.trim() !== "") return false;
	const turns = useAskStore.getState().turns;
	const confirm = waiting.get(turns[turns.length - 1]?.id ?? "");
	if (!confirm) return false;
	e.preventDefault();
	if (!e.repeat && !e.nativeEvent.isComposing) confirm();
	return true;
}
