"use client";

import { useAccount } from "@/components/providers/account-provider";
import { useAskStore, type AskTurn } from "@/components/jev/ask-store";
import type { JevStatus, KeyStatus } from "@/lib/jev/client";
import { engineName, inEngineOrder, isEngine, providerEngine, type EngineName, type Provider } from "@/lib/jev/engines";

/**
 * Who answers Ask in this session, as the UI names it. The server's order:
 * the user's own keys before the deployment's, Jev before SubQ. With no
 * working key Kage answers, so the button reads "Ask Kage".
 */
export function askName(status: JevStatus): EngineName {
	const keys: Record<Provider, KeyStatus | undefined> = { typesafe: status, subq: status.subq };
	const first = inEngineOrder((source, provider) => (keys[provider]?.source === source && keys[provider]?.live ? provider : null))[0];
	if (first) return engineName(providerEngine(first.provider));
	return status.kage ? "Kage" : "Jev";
}

/**
 * The engine behind the latest real answer. A key can exist and still fail
 * (expired, revoked), and then every answer comes from the Kage fallback, so
 * this beats the guess from the key. Keyword and suggested answers name no engine.
 */
export function answeredBy(turns: AskTurn[]): EngineName | null {
	for (let i = turns.length - 1; i >= 0; i--) {
		const source = turns[i]!.answer?.plan.source;
		if (isEngine(source)) return engineName(source);
	}
	return null;
}

export function useAnsweredBy() {
	return useAskStore((s) => answeredBy(s.turns));
}

export function useAskName() {
	const guess = askName(useAccount().jev);
	return useAnsweredBy() ?? guess;
}
