"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Command as CommandPrimitive } from "cmdk";
import { Inbox, LayoutGrid, Mail, PenSquare, Search, Sparkles, User, Users, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { withAccount } from "@/lib/account-request";
import { BAR_MESSAGES, BAR_QUERY_MAX, barGroups, flatItems, hitsFor, searchable, type BarHits, type BarIcon } from "@/lib/bar/items";
import { ravenBar, type BarAction } from "@/lib/desktop/bar";
import type { Contact } from "@/lib/mail/contact-match";
import type { MailSummary } from "@/lib/mail/types";
import { modKeyLabel } from "@/lib/utils";

export type BarAccount = { key: string; email: string };

export const BAR_SEARCH_DELAY_MS = 180;

const ICONS: Record<BarIcon, LucideIcon> = {
	write: PenSquare,
	inbox: Inbox,
	overview: LayoutGrid,
	people: Users,
	person: User,
	message: Mail,
	search: Search,
	ask: Sparkles,
};

class SignedOut extends Error {}

async function load<T>(account: string, url: string, signal: AbortSignal): Promise<T> {
	const res = await fetch(url, { signal, cache: "no-store", headers: withAccount(account, { accept: "application/json" }) });
	if (res.status === 401) throw new SignedOut();
	const body = (await res.json().catch(() => null)) as { ok: true; data: T } | { ok: false } | null;
	if (!res.ok || !body?.ok) throw new Error(`request failed (${res.status})`);
	return body.data;
}

export function RavenBar({ account }: { account: BarAccount | null }) {
	const router = useRouter();
	const refresh = React.useCallback(() => router.refresh(), [router]);
	React.useEffect(() => {
		window.addEventListener("focus", refresh);
		return () => window.removeEventListener("focus", refresh);
	}, [refresh]);
	if (!account) return <SignedOutBar />;
	return <Bar key={account.key} account={account} onSignedOut={refresh} />;
}

function SignedOutBar() {
	return (
		<main
			className="flex h-svh flex-col items-center justify-center gap-3 bg-popover p-6 text-center text-popover-foreground"
			onKeyDown={(event) => {
				if (event.key === "Escape") ravenBar()?.hide();
			}}
		>
			<p className="text-sm">Sign in to Raven to use the bar.</p>
			<Button size="sm" autoFocus onClick={() => ravenBar()?.act({ kind: "open" })}>
				Open Raven
			</Button>
		</main>
	);
}

function Bar({ account, onSignedOut }: { account: BarAccount; onSignedOut: () => void }) {
	const [query, setQuery] = React.useState("");
	const [selected, setSelected] = React.useState("");
	const input = React.useRef<HTMLInputElement>(null);
	const term = useDebouncedValue(query.trim(), BAR_SEARCH_DELAY_MS);

	const contacts = useQuery({
		queryKey: ["bar", "contacts", account.key],
		queryFn: ({ signal }) => load<Contact[]>(account.key, "/api/mail/contacts", signal),
		staleTime: 5 * 60_000,
		retry: false,
	});
	const search = useQuery({
		queryKey: ["bar", "search", account.key, term],
		queryFn: async ({ signal }): Promise<BarHits> => {
			const params = new URLSearchParams({ folder: "INBOX", q: term, limit: String(BAR_MESSAGES) });
			const page = await load<{ messages: MailSummary[] }>(account.key, `/api/mail/messages?${params}`, signal);
			return { term, messages: page.messages };
		},
		enabled: searchable(term),
		placeholderData: keepPreviousData,
		staleTime: 0,
		gcTime: 0,
		retry: false,
	});

	const signedOut = contacts.error instanceof SignedOut || search.error instanceof SignedOut;
	React.useEffect(() => {
		if (signedOut) onSignedOut();
	}, [signedOut, onSignedOut]);

	React.useEffect(() => {
		const clear = () => setQuery("");
		const focus = () => input.current?.focus();
		window.addEventListener("blur", clear);
		window.addEventListener("focus", focus);
		return () => {
			window.removeEventListener("blur", clear);
			window.removeEventListener("focus", focus);
		};
	}, []);

	const groups = barGroups({
		account: account.key,
		self: account.email,
		query,
		contacts: contacts.data ?? [],
		messages: hitsFor(query, search.data),
	});
	const items = flatItems(groups);
	const active = items.find((item) => item.id.toLowerCase() === selected.toLowerCase());
	const searching = searchable(query) && (search.isFetching || term !== query.trim());

	function run(action: BarAction) {
		setQuery("");
		ravenBar()?.act(action);
	}

	return (
		<main className="flex h-svh flex-col overflow-hidden bg-popover text-popover-foreground">
			<Command
				shouldFilter={false}
				loop
				value={selected}
				onValueChange={setSelected}
				label="Raven bar"
				className="min-h-0 flex-1 rounded-none! p-0"
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						event.preventDefault();
						if (query) setQuery("");
						else ravenBar()?.hide();
						return;
					}
					if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
						event.preventDefault();
						if (active?.alt) run(active.alt.action);
					}
				}}
			>
				<div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-3.5">
					<Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					<CommandPrimitive.Input
						ref={input}
						autoFocus
						value={query}
						onValueChange={setQuery}
						maxLength={BAR_QUERY_MAX}
						placeholder="Search the Inbox, find a person, write, or ask…"
						className="h-full w-full min-w-0 bg-transparent text-base outline-hidden placeholder:text-muted-foreground"
					/>
				</div>
				<CommandList className="max-h-none min-h-0 flex-1 p-1">
					{groups.map((group) => (
						<CommandGroup key={group.heading} heading={group.heading}>
							{group.items.map((item) => {
								const Icon = ICONS[item.icon];
								return (
									<CommandItem key={item.id} value={item.id} onSelect={() => run(item.action)}>
										<Icon aria-hidden />
										<span className="min-w-0 truncate">{item.label}</span>
										{item.hint && <CommandShortcut className="max-w-[45%] shrink-0 truncate tracking-normal">{item.hint}</CommandShortcut>}
									</CommandItem>
								);
							})}
						</CommandGroup>
					))}
				</CommandList>
			</Command>
			<footer className="flex h-9 shrink-0 items-center gap-3 border-t border-border px-3 text-xs text-muted-foreground">
				<span className="min-w-0 truncate">
					Mailbox: <span className="text-foreground">{account.email}</span>
				</span>
				<span role="status" className="shrink-0">
					{searching ? "Searching the Inbox…" : ""}
				</span>
				<span className="ml-auto flex min-w-0 shrink-0 items-center gap-3">
					{active?.alt && (
						<span className="flex min-w-0 items-center gap-1">
							<Kbd>{modKeyLabel()}</Kbd>
							<Kbd>↵</Kbd>
							<span className="max-w-40 truncate">{active.alt.label}</span>
						</span>
					)}
					<span className="flex items-center gap-1">
						<Kbd>↵</Kbd> Open
					</span>
					<span className="flex items-center gap-1">
						<Kbd>Esc</Kbd> {query ? "Clear" : "Close"}
					</span>
				</span>
			</footer>
		</main>
	);
}
