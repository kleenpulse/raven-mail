export class SendCancelledError extends Error {
	constructor() {
		super("Not sent.");
		this.name = "SendCancelledError";
	}
}

type Entry = { controller: AbortController; expires: number };

const KEEP_MS = 5 * 60_000;
const STORE = Symbol.for("raven.send-cancel");

function entries(): Map<string, Entry> {
	const host = globalThis as { [STORE]?: Map<string, Entry> };
	return (host[STORE] ??= new Map());
}

const keyOf = (owner: string, id: string) => `${owner}:${id}`;

function entryFor(owner: string, id: string, now: number): Entry {
	const live = entries();
	for (const [key, entry] of live) if (entry.expires <= now) live.delete(key);
	const key = keyOf(owner, id);
	const entry = live.get(key) ?? { controller: new AbortController(), expires: 0 };
	entry.expires = now + KEEP_MS;
	live.set(key, entry);
	return entry;
}

export function trackSend(owner: string, id: string, now = Date.now()): { signal: AbortSignal; done: () => void } {
	const entry = entryFor(owner, id, now);
	return { signal: entry.controller.signal, done: () => void entries().delete(keyOf(owner, id)) };
}

export function cancelSend(owner: string, id: string, now = Date.now()): void {
	entryFor(owner, id, now).controller.abort();
}

export function throwIfCancelled(signal: AbortSignal | undefined): void {
	if (signal?.aborted) throw new SendCancelledError();
}
