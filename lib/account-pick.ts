const TAB_KEY = "raven-account";

let picked: string | null = null;
const listeners = new Set<() => void>();
let switcher: ((account: string) => void) | null = null;

export function subscribePick(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function getPick(): string | null {
	return picked;
}

export function rememberedPick(): string | null {
	try {
		return sessionStorage.getItem(TAB_KEY);
	} catch {
		return null;
	}
}

function remember(account: string | null): boolean {
	try {
		if (account) sessionStorage.setItem(TAB_KEY, account);
		else sessionStorage.removeItem(TAB_KEY);
		return true;
	} catch {
		return false;
	}
}

export function setPick(account: string | null): void {
	remember(account);
	if (picked === account) return;
	picked = account;
	for (const listener of [...listeners]) listener();
}

export function setSwitcher(next: ((account: string) => void) | null): void {
	switcher = next;
}

export function requestSwitch(account: string): void {
	switcher?.(account);
}
