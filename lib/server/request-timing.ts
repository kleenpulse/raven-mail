import { AsyncLocalStorage } from "node:async_hooks";
import { serverTiming } from "@/lib/server/server-timing";

type Handler = (request: Request) => Promise<Response>;

const ledgers = new AsyncLocalStorage<Map<string, number>>();

export function addTiming(phase: string, ms: number): void {
	const ledger = ledgers.getStore();
	if (ledger) ledger.set(phase, (ledger.get(phase) ?? 0) + ms);
}

export async function timePhase<T>(phase: string, fn: () => Promise<T>): Promise<T> {
	const started = performance.now();
	try {
		return await fn();
	} finally {
		addTiming(phase, performance.now() - started);
	}
}

export function timed(handler: Handler): Handler {
	return (request) => {
		const ledger = new Map<string, number>();
		const started = performance.now();
		return ledgers.run(ledger, async () => {
			const response = await handler(request);
			const phases = { ...Object.fromEntries(ledger), total: performance.now() - started };
			response.headers.set("Server-Timing", serverTiming(phases));
			return response;
		});
	};
}
