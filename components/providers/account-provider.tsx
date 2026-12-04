"use client";

import * as React from "react";
import { parseAsString, useQueryStates } from "nuqs";
import type { JevStatus } from "@/lib/jev/client";
import type { DecisionEngine } from "@/lib/jev/engines";
import { bindAccount, boundAccount, subscribeBound } from "@/lib/account-bind";
import { getPick, rememberedPick, setPick, setSwitcher, subscribePick } from "@/lib/account-pick";
import { withAccount } from "@/lib/account-request";

export type Account = {
	key: string;
	email: string;
	displayName: string;
	provider: string;
	/** Which TypeSafe key Jev uses for this session. Never the key itself. */
	jev: JevStatus;
	engine?: DecisionEngine | null;
};

type Accounts = {
	accounts: readonly Account[];
	switchTo: (account: string) => void;
};

const AccountContext = React.createContext<Account | null>(null);
const AccountsContext = React.createContext<Accounts | null>(null);

export function AccountProvider({
	account,
	children,
}: {
	account: Account;
	children: React.ReactNode;
}) {
	return <AccountContext value={account}>{children}</AccountContext>;
}

export function useAccount(): Account {
	const account = React.use(AccountContext);
	if (!account) throw new Error("useAccount must be used inside <AccountProvider>");
	return account;
}

const stay = () => undefined;

export function useAccounts(): Accounts {
	const account = useAccount();
	const all = React.use(AccountsContext);
	return React.useMemo(() => all ?? { accounts: [account], switchTo: stay }, [all, account]);
}

const MAILBOX_URL = {
	folder: parseAsString,
	uid: parseAsString,
	mid: parseAsString,
	q: parseAsString,
	tab: parseAsString,
	compose: parseAsString,
	i: parseAsString,
};

function land(account: string, { point = true }: { point?: boolean } = {}) {
	bindAccount(account);
	setPick(account);
	if (!point) return;
	void fetch("/api/account/active", { method: "POST", headers: withAccount(account), keepalive: true }).catch(stay);
}

export function AccountsProvider({
	accounts,
	initial,
	children,
}: {
	accounts: Account[];
	initial: string;
	children: React.ReactNode;
}) {
	const pick = React.useSyncExternalStore(subscribePick, getPick, () => null);
	const active = accounts.find((a) => a.key === pick) ?? accounts.find((a) => a.key === initial) ?? accounts[0];
	if (!active) throw new Error("AccountsProvider needs at least one mailbox");
	const [, setMailboxUrl] = useQueryStates(MAILBOX_URL);
	const latest = React.useRef({ accounts, active: active.key });
	const expected = React.useRef(active.key);
	React.useEffect(() => {
		latest.current = { accounts, active: active.key };
	});

	const switchTo = React.useCallback(
		(account: string) => {
			const now = latest.current;
			if (account === now.active || !now.accounts.some((a) => a.key === account)) return;
			expected.current = account;
			void setMailboxUrl(null);
			land(account);
		},
		[setMailboxUrl],
	);

	React.useEffect(() => {
		if (expected.current === active.key) return;
		expected.current = active.key;
		void setMailboxUrl(null);
	}, [active.key, setMailboxUrl]);

	React.useEffect(() => {
		const now = latest.current;
		const saved = rememberedPick();
		if (saved && saved !== now.active && now.accounts.some((a) => a.key === saved)) {
			expected.current = saved;
			land(saved, { point: false });
		} else setPick(now.active);
	}, []);

	React.useEffect(() => {
		setSwitcher(switchTo);
		return () => setSwitcher(null);
	}, [switchTo]);

	const all = React.useMemo(() => ({ accounts, switchTo }), [accounts, switchTo]);

	return (
		<AccountsContext value={all}>
			<AccountContext value={active}>{children}</AccountContext>
		</AccountsContext>
	);
}

function claim(account: string): null {
	if (typeof window !== "undefined" && boundAccount() === null) bindAccount(account);
	return null;
}

function Scoped({ account, children }: { account: string; children: React.ReactNode }) {
	React.useState(() => claim(account));
	const bound = React.useSyncExternalStore(subscribeBound, boundAccount, () => account);
	React.useLayoutEffect(() => {
		bindAccount(account);
	}, [account]);
	return bound === account ? children : null;
}

export function AccountScope({ children }: { children: React.ReactNode }) {
	const { key } = useAccount();
	return (
		<Scoped key={key} account={key}>
			{children}
		</Scoped>
	);
}
