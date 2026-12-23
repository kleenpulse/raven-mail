import * as React from "react";

const PREFIX = "raven-life-hidden:v1:";
const MAX_HIDDEN = 200;
const EMPTY: readonly string[] = [];

const listeners = new Set<() => void>();
const lists = new Map<string, readonly string[]>();

function read(account: string): readonly string[] {
	const known = lists.get(account);
	if (known) return known;
	let list: readonly string[] = EMPTY;
	try {
		const raw: unknown = JSON.parse(localStorage.getItem(PREFIX + account) ?? "[]");
		if (Array.isArray(raw)) list = raw.filter((item): item is string => typeof item === "string").slice(-MAX_HIDDEN);
	} catch {
		list = EMPTY;
	}
	lists.set(account, list);
	return list;
}

function write(account: string, list: readonly string[]) {
	lists.set(account, list);
	try {
		if (list.length) localStorage.setItem(PREFIX + account, JSON.stringify(list));
		else localStorage.removeItem(PREFIX + account);
	} catch {
		lists.set(account, list);
	}
	for (const listener of listeners) listener();
}

export function hideLifeCard(account: string, key: string): void {
	const list = read(account);
	if (!list.includes(key)) write(account, [...list, key].slice(-MAX_HIDDEN));
}

export function showLifeCard(account: string, key: string): void {
	write(
		account,
		read(account).filter((item) => item !== key),
	);
}

export function forgetHiddenLife(account: string): void {
	write(account, EMPTY);
}

export function showAllLifeCards(): void {
	try {
		for (const key of Object.keys(localStorage)) {
			if (key.startsWith(PREFIX)) localStorage.removeItem(key);
		}
	} catch {
		lists.clear();
	}
	lists.clear();
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useHiddenLife(account: string): readonly string[] {
	return React.useSyncExternalStore(
		subscribe,
		() => read(account),
		() => EMPTY,
	);
}
