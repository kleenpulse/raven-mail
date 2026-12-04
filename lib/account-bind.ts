type Binder = (next: string, prev: string | null) => void;

let bound: string | null = null;
const binders = new Set<Binder>();
const watchers = new Set<() => void>();

export function subscribeBound(watcher: () => void): () => void {
	watchers.add(watcher);
	return () => watchers.delete(watcher);
}

export function boundAccount(): string | null {
	return bound;
}

export function onAccountBind(binder: Binder): void {
	binders.add(binder);
	if (bound !== null) binder(bound, null);
}

export function bindAccount(account: string): void {
	if (bound === account) return;
	const prev = bound;
	bound = account;
	for (const binder of binders) binder(account, prev);
	for (const watcher of [...watchers]) watcher();
}

export function unbindAccount(): void {
	bound = null;
	for (const watcher of [...watchers]) watcher();
}

export const accountStorageKey = (base: string, account: string) => `${base}:${account}`;

export function forgetAccountStorage(storage: Pick<Storage, "length" | "key" | "removeItem">, base: string, account?: string): void {
	const names: string[] = [];
	for (let i = 0; i < storage.length; i++) {
		const name = storage.key(i);
		if (name && (account ? name === accountStorageKey(base, account) : name === base || name.startsWith(`${base}:`))) names.push(name);
	}
	for (const name of names) storage.removeItem(name);
}
