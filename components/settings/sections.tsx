"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { ExternalLink, KeyRound, LogOut, Paperclip } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { SIGNATURE_MAX } from "@/lib/mail/signature";
import { HOME_TABS, OPTIONAL_TABS, TAB_LABEL, type HomeTab } from "@/lib/mail/split-inbox";
import { useAccount, useAccounts } from "@/components/providers/account-provider";
import { askName as answeringEngine, useAskName } from "@/components/jev/ask-name";
import { centerOf, revealTheme, type ThemeChoice } from "@/components/shell/theme-toggle";
import { sectionEntries, type SectionId, type SettingEntry } from "@/components/settings";
import { RavenServerRow } from "@/components/settings/raven-server-row";
import { useAndroidBridge } from "@/hooks/use-android";
import {
	PrefSegmentedRow,
	PrefSwitchRow,
	resetWithUndo,
	Segmented,
	SettingRow,
	SettingsCard,
} from "@/components/settings/setting-row";
import { stopPreloading } from "@/hooks/use-preload-in-view";
import { showAllLifeCards } from "@/lib/life/hidden";
import { requestChangelogOpen } from "@/components/whats-new/store";
import { EntryList, useReleases } from "@/components/whats-new/whats-new";
import { forgetWeatherPlace, useTemperatureUnit, type TemperatureUnit } from "@/hooks/use-local-weather";
import { useSignOut, useSignOutMailbox } from "@/hooks/use-sign-out";
import { useRefreshIntegrations } from "@/hooks/use-integrations";
import { removeJevKeyAction, removeSubqKeyAction, saveJevKeyAction, saveSubqKeyAction } from "@/lib/actions/jev-key";
import type { JevStatus, KeyStatus } from "@/lib/jev/client";
import type { FallbackReason } from "@/lib/jev/fallbacks";
import { Input } from "@/components/ui/input";
import { APP_VERSION } from "@/lib/changelog/seen";
import { initials } from "@/lib/format";
import { SOURCE_URL } from "@/lib/site";
import { SHORTCUTS } from "@/lib/keyboard";
import { DEFAULT_MAIL_LAYOUT, writeMailLayoutCookie } from "@/lib/mail/reader-layout";
import { TAB_SPRING } from "@/lib/motion";
import type { NotifyBannerPosition } from "@/lib/prefs/schema";
import { setPref, usePref, usePrefsStore } from "@/lib/prefs/store";
import { clearPersistedQueries } from "@/lib/query-persist";
import { cn, modKeyLabel } from "@/lib/utils";
import { playStepAudio } from "@/components/tour/audio";
import { requestTourResume, requestTourRestart } from "@/components/tour/store";
import { setTourVoice, useTourStateStore } from "@/lib/tour/state";
import { DEFAULT_TOUR_STATE, TOUR_VOICES, VOICE_LABELS, type TourVoice } from "@/lib/tour/types";
import { BlockedSendersRow } from "@/components/settings/blocked-senders-row";
import { DeleteDataRow } from "@/components/settings/delete-data-row";
import { SystemNotificationsRow } from "@/components/settings/system-notifications-row";
import { UpdatesRow } from "@/components/settings/updates-row";
import { ravenDesktop, type DesktopMailAppStatus } from "@/lib/desktop/bridge";
import { NewRuleRow, RuleActivityRow, RulesListRow } from "@/components/settings/rules-rows";

/* ─── Appearance ─────────────────────────────────────────────────────── */

const THEMES: { value: ThemeChoice; label: string }[] = [
	{ value: "system", label: "System" },
	{ value: "light", label: "Ember" },
	{ value: "dark", label: "Nebula" },
];

function ThemeRow() {
	const { theme, setTheme } = useTheme();
	// next-themes knows nothing during SSR; show the default until it does.
	const mounted = React.useSyncExternalStore(
		() => () => {},
		() => true,
		() => false,
	);
	const value = (mounted && (theme as ThemeChoice | undefined)) || "system";
	const origin = React.useRef<HTMLDivElement>(null);
	const choose = (next: ThemeChoice) => revealTheme(next, setTheme, origin.current ? centerOf(origin.current) : undefined);
	return (
		<SettingRow id="theme" layout="wide" modified={value !== "system"} onReset={() => choose("system")}>
			{(labelId) => (
				<div ref={origin}>
					<Segmented value={value} options={THEMES} onChange={choose} labelledBy={labelId} />
				</div>
			)}
		</SettingRow>
	);
}

const PREVIEW_ROWS = [
	{ from: "Mara Ellis", subject: "Launch checklist, final pass", preview: "Two items left before we flip the switch…", time: "09:41", unread: true, clip: true },
	{ from: "Linear", subject: "3 issues assigned to you", preview: "RAV-212 · Undo window ignores…", time: "08:02", unread: false, clip: false },
	{ from: "Jonah Park", subject: "Re: Friday offsite", preview: "Works for me, I'll bring the projector.", time: "Mon", unread: false, clip: false },
];

/** Three list rows on the same density variables as the real list; they react through CSS alone. */
function AppearancePreview() {
	return (
		<div aria-hidden className="bento overflow-hidden p-3">
			<p className="readout px-2 pb-2">Preview</p>
			<div className="space-y-(--row-gap)">
				{PREVIEW_ROWS.map((row, i) => (
					<div
						key={row.from}
						className={cn(
							"flex items-center gap-3 rounded-[20px] px-3 py-(--row-py) transition-[padding] duration-200",
							i === 0 ? "bg-signal-soft ring-1 ring-signal/30 dark:ring-signal/45" : "bg-sheet dark:bg-card-nested dark:ring-1 dark:ring-glass-border",
						)}
					>
						<span className="grid size-9 shrink-0 place-items-center rounded-full bg-card-nested font-display text-[12px] font-semibold ring-1 ring-border dark:bg-signal-soft dark:text-signal dark:ring-glass-border">
							{initials(row.from)}
						</span>
						<div className="min-w-0 flex-1">
							<div className="flex items-center gap-2">
								{row.unread && <span className="size-2 shrink-0 rounded-full bg-signal" />}
								<span className={cn("truncate text-[14px] leading-5", row.unread ? "font-semibold" : "font-medium text-foreground/80")}>
									{row.from}
								</span>
								<span className="ml-auto flex shrink-0 items-center gap-2">
									{row.clip && <Paperclip className="size-3.5 text-ink-2" />}
									<span className="font-mono text-[11px] tracking-wide text-ink-2 tabular">{row.time}</span>
								</span>
							</div>
							<p className="mt-0.5 truncate text-[13.5px] leading-5 text-foreground/80">
								{row.subject}
								<span className="text-ink-2"> — {row.preview}</span>
							</p>
						</div>
					</div>
				))}
			</div>
		</div>
	);
}

/* ─── Mail ───────────────────────────────────────────────────────────── */

const UNDO_OPTIONS = [
	{ value: "5000", label: "5s" },
	{ value: "10000", label: "10s" },
	{ value: "20000", label: "20s" },
	{ value: "30000", label: "30s" },
] as const;

function UndoRow() {
	const value = usePref("mail.undoMs");
	return (
		<SettingRow id="undo" layout="wide">
			{(labelId) => (
				<Segmented
					value={String(value) as (typeof UNDO_OPTIONS)[number]["value"]}
					options={UNDO_OPTIONS}
					onChange={(next) => setPref("mail.undoMs", Number(next) as 5000 | 10_000 | 20_000 | 30_000)}
					labelledBy={labelId}
				/>
			)}
		</SettingRow>
	);
}

/** Kinds of mail as toggle chips. `onChange` gets the new pick, in tab order. */
function KindChips<T extends HomeTab>({
	kinds,
	picked,
	onChange,
	labelId,
	disabled = false,
}: {
	kinds: readonly T[];
	picked: readonly T[];
	onChange: (next: T[]) => void;
	labelId: string;
	disabled?: boolean;
}) {
	return (
		<div role="group" aria-labelledby={labelId} className={cn("flex flex-wrap gap-1.5", disabled && "opacity-50")}>
			{kinds.map((kind) => {
				const pressed = picked.includes(kind);
				return (
					<button
						key={kind}
						type="button"
						aria-pressed={pressed}
						disabled={disabled}
						onClick={() => onChange(pressed ? picked.filter((k) => k !== kind) : kinds.filter((k) => k === kind || picked.includes(k)))}
						className={cn(
							"h-8 rounded-pill px-3.5 text-[13px] ring-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
							pressed
								? "bg-inverse text-inverse-foreground ring-transparent dark:bg-signal-soft dark:text-signal"
								: "text-ink-2 ring-border hover:text-foreground dark:ring-glass-border",
						)}
					>
						{TAB_LABEL[kind]}
					</button>
				);
			})}
		</div>
	);
}

function SplitTabsRow() {
	const shown = usePref("mail.splitTabs");
	const on = usePref("mail.splitInbox");
	return (
		<SettingRow id="split-tabs" layout="stack">
			{(labelId) => (
				<KindChips kinds={OPTIONAL_TABS} picked={shown} onChange={(next) => setPref("mail.splitTabs", next)} labelId={labelId} disabled={!on} />
			)}
		</SettingRow>
	);
}

const UNDO_SEND_OPTIONS = [
	{ value: "0", label: "Off" },
	{ value: "5000", label: "5s" },
	{ value: "10000", label: "10s" },
	{ value: "20000", label: "20s" },
	{ value: "30000", label: "30s" },
] as const;

function UndoSendRow() {
	const value = usePref("mail.undoSend");
	return (
		<SettingRow id="undo-send" layout="wide">
			{(labelId) => (
				<Segmented
					value={String(value) as (typeof UNDO_SEND_OPTIONS)[number]["value"]}
					options={UNDO_SEND_OPTIONS}
					onChange={(next) => setPref("mail.undoSend", Number(next) as 0 | 5000 | 10_000 | 20_000 | 30_000)}
					labelledBy={labelId}
				/>
			)}
		</SettingRow>
	);
}

function SignatureRow() {
	const value = usePref("mail.signature");
	return (
		<SettingRow id="signature" layout="stack">
			{(labelId) => (
				<Textarea
					aria-labelledby={labelId}
					value={value}
					onChange={(e) => setPref("mail.signature", e.target.value.slice(0, SIGNATURE_MAX))}
					maxLength={SIGNATURE_MAX}
					rows={4}
					placeholder={"Sam Rivera\nRaven"}
					className="min-h-24 resize-y font-mono text-[13px]"
				/>
			)}
		</SettingRow>
	);
}

function MailLayoutRow() {
	return (
		<SettingRow id="mail-layout">
			{(labelId) => (
				<Button
					variant="surface"
					size="pill-sm"
					aria-describedby={labelId}
					onClick={() => {
						writeMailLayoutCookie(DEFAULT_MAIL_LAYOUT);
						toast.success("Mail layout reset");
					}}
				>
					Reset
				</Button>
			)}
		</SettingRow>
	);
}

/** Desktop only. On Windows the user picks Raven in Windows Settings, so the row checks again on return. */
function EmailLinksRow() {
	const [status, setStatus] = React.useState<DesktopMailAppStatus | null>(null);
	const [busy, setBusy] = React.useState(false);

	React.useEffect(() => {
		const mailApp = ravenDesktop()?.mailApp;
		if (!mailApp) return;
		const check = () => void mailApp.status().then(setStatus, () => setStatus(null));
		check();
		window.addEventListener("focus", check);
		return () => window.removeEventListener("focus", check);
	}, []);

	async function claim() {
		const mailApp = ravenDesktop()?.mailApp;
		if (!mailApp) return;
		setBusy(true);
		try {
			const next = await mailApp.claim();
			setStatus(next);
			if (!next.viaSettings && !next.isDefault) toast.error("Raven couldn't become the app for email links");
		} catch {
			toast.error("Raven couldn't become the app for email links");
		} finally {
			setBusy(false);
		}
	}

	return (
		<SettingRow id="email-links">
			{(labelId) =>
				status?.isDefault ? (
					<span className="text-[13px] text-ink-2">Raven opens them</span>
				) : (
					<Button variant="surface" size="pill-sm" aria-describedby={labelId} disabled={!status || busy} onClick={() => void claim()}>
						{status?.viaSettings ? "Choose in Windows…" : "Use Raven"}
					</Button>
				)
			}
		</SettingRow>
	);
}

/* ─── Notifications ──────────────────────────────────────────────────── */

const CORNERS: { value: NotifyBannerPosition; label: string; place: string }[] = [
	{ value: "top-left", label: "Top left", place: "items-start justify-start" },
	{ value: "top-right", label: "Top right", place: "items-start justify-end" },
	{ value: "bottom-left", label: "Bottom left", place: "items-end justify-start" },
	{ value: "bottom-right", label: "Bottom right", place: "items-end justify-end" },
];

function NotifyKindsRow() {
	const kinds = usePref("notify.kinds");
	return (
		<SettingRow id="notify-kinds" layout="stack">
			{(labelId) => <KindChips kinds={HOME_TABS} picked={kinds} onChange={(next) => setPref("notify.kinds", next)} labelId={labelId} />}
		</SettingRow>
	);
}

/** A little screen: pick the corner, and the banner springs over to it. */
function BannerPositionRow() {
	const value = usePref("notify.bannerPosition");
	const layoutId = React.useId();
	return (
		<SettingRow id="banner-position" layout="wide">
			{(labelId) => (
				<RadioGroup
					value={value}
					onValueChange={(next) => setPref("notify.bannerPosition", next as NotifyBannerPosition)}
					aria-labelledby={labelId}
					className="grid h-[88px] w-[140px] grid-cols-2 grid-rows-2 gap-1 rounded-[16px] bg-sheet p-1.5 ring-1 ring-border dark:bg-background/40 dark:ring-glass-border"
				>
					{CORNERS.map((c) => (
						<Radio.Root
							key={c.value}
							value={c.value}
							aria-label={c.label}
							className={cn(
								"group/corner relative flex rounded-[11px] p-1.5 outline-none transition-colors hover:bg-card-nested focus-visible:ring-2 focus-visible:ring-ring",
								c.place,
							)}
						>
							{value === c.value ? (
								<motion.span
									layoutId={layoutId}
									transition={TAB_SPRING}
									className="h-3 w-11 rounded-full bg-signal shadow-glow"
								/>
							) : (
								<span className="h-3 w-11 rounded-full bg-foreground/[0.07] opacity-0 transition-opacity group-hover/corner:opacity-100" />
							)}
						</Radio.Root>
					))}
				</RadioGroup>
			)}
		</SettingRow>
	);
}

const TEMPERATURE_UNITS: { value: TemperatureUnit; label: string }[] = [
	{ value: "celsius", label: "Celsius" },
	{ value: "fahrenheit", label: "Fahrenheit" },
];

/** Shows the language's guess until the user picks; reset forgets the pick, so the Overview asks again. */
function TemperatureUnitRow() {
	const { unit, guess, answered } = useTemperatureUnit();
	return (
		<SettingRow id="temperature-unit" layout="wide" modified={answered && unit !== guess}>
			{(labelId) => (
				<Segmented value={unit} options={TEMPERATURE_UNITS} onChange={(next) => setPref("overview.temperatureUnit", next)} labelledBy={labelId} />
			)}
		</SettingRow>
	);
}

/** Any change starts over: off forgets a shared place, on lets Raven ask again after a "no". */
function LocalWeatherRow() {
	return (
		<PrefSwitchRow
			id="local-weather"
			pref="overview.localWeather"
			onChange={(on) => {
				forgetWeatherPlace();
				if (on) return;
				toast("Local weather is off", {
					description: "Raven won't look up where you are. A location you shared was removed from this device.",
					action: { label: "Undo", onClick: () => setPref("overview.localWeather", true) },
				});
			}}
		/>
	);
}

function LifeCardsRow() {
	return (
		<PrefSwitchRow
			id="life-cards"
			pref="overview.lifeCards"
			onChange={(on) => {
				if (on) showAllLifeCards();
			}}
		/>
	);
}

/* ─── Sync & Storage ─────────────────────────────────────────────────── */

function OfflineCacheRow() {
	return (
		<PrefSwitchRow
			id="offline-cache"
			pref="sync.offlineCache"
			onChange={(on) => {
				if (on) return;
				void clearPersistedQueries();
				toast("Stopped saving mail here", {
					description: "Saved mail was removed from this device.",
					action: { label: "Undo", onClick: () => setPref("sync.offlineCache", true) },
				});
			}}
		/>
	);
}

function ClearCacheRow() {
	const qc = useQueryClient();
	const [busy, setBusy] = React.useState(false);

	async function clear() {
		setBusy(true);
		try {
			// Before the reset: a preload landing after it would put the old bodies back.
			stopPreloading();
			await clearPersistedQueries();
			qc.removeQueries({ type: "inactive" });
			await qc.resetQueries();
			toast.success("Saved mail cleared", { description: "Downloading fresh copies." });
		} finally {
			setBusy(false);
		}
	}

	return (
		<SettingRow id="clear-cache">
			{(labelId) => (
				<Dialog>
					<DialogTrigger render={<Button variant="surface" size="pill-sm" aria-describedby={labelId} />}>Clear…</DialogTrigger>
					<DialogContent className="rounded-[24px] p-5">
						<DialogHeader>
							<DialogTitle>Clear saved mail?</DialogTitle>
							<DialogDescription>
								Your saved mail, folders and overview are removed from this device and downloaded again. Nothing
								changes on your mail server.
							</DialogDescription>
						</DialogHeader>
						{/* DialogFooter's bleed assumes p-4; this dialog is p-5 with 24px corners. */}
						<DialogFooter className="-mx-5 -mb-5 rounded-b-[24px] px-5">
							<DialogClose render={<Button variant="surface" size="pill-sm" />}>Cancel</DialogClose>
							<DialogClose render={<Button variant="destructive" size="pill-sm" disabled={busy} onClick={() => void clear()} />}>
								Clear
							</DialogClose>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			)}
		</SettingRow>
	);
}

/* ─── Keyboard ───────────────────────────────────────────────────────── */

function ShortcutListRow() {
	const singleKey = usePref("keyboard.singleKey");
	const askName = useAskName();
	const mod = React.useSyncExternalStore(
		() => () => {},
		() => modKeyLabel(),
		() => "Ctrl",
	);
	return (
		<SettingRow id="shortcut-list" layout="stack">
			{(labelId) => (
				<ul aria-labelledby={labelId} className="grid gap-x-8 sm:grid-cols-2">
					{SHORTCUTS.map((s) => {
						const off = s.single && !singleKey;
						return (
							<li
								key={s.label}
								className={cn("flex min-h-10 items-center justify-between gap-3 border-b border-border/60 py-1.5 dark:border-glass-border", off && "opacity-45")}
							>
								<span className="text-[13px] text-foreground">
									{s.label.replace("Ask Jev", `Ask ${askName}`)}
									<span className="ml-2 text-[11px] text-ink-2">{off ? "Off" : s.scope}</span>
								</span>
								<KbdGroup>
									{s.keys.map((k) => (
										<Kbd key={k} className="h-6 min-w-6 rounded-md bg-sheet px-1.5 font-mono text-[11px] ring-1 ring-border dark:bg-card-nested dark:ring-glass-border">
											{k === "mod" ? mod : k}
										</Kbd>
									))}
								</KbdGroup>
							</li>
						);
					})}
				</ul>
			)}
		</SettingRow>
	);
}

/* ─── Account & About ────────────────────────────────────────────────── */

function IdentityRow() {
	const account = useAccount();
	return (
		<SettingRow id="identity" layout="stack">
			{() => (
				<div className="flex items-center gap-3">
					<span className="grid size-11 shrink-0 place-items-center rounded-full bg-card-nested font-display text-sm font-semibold ring-1 ring-border dark:bg-signal-soft dark:text-signal dark:ring-glass-border">
						{initials(account.displayName, account.email)}
					</span>
					<div className="min-w-0">
						<p className="truncate text-[14px] font-medium">{account.displayName}</p>
						<p className="truncate text-[13px] text-ink-2">{account.email}</p>
						<p className="readout mt-1">{account.provider}</p>
					</div>
				</div>
			)}
		</SettingRow>
	);
}

function SignOutRow() {
	const signOut = useSignOut();
	const signOutMailbox = useSignOutMailbox();
	const account = useAccount();
	const several = useAccounts().accounts.length > 1;
	return (
		<SettingRow id="sign-out">
			{(labelId) => (
				<div className="flex flex-wrap justify-end gap-2">
					{several && (
						<Button variant="surface" size="pill-sm" aria-describedby={labelId} onClick={() => void signOutMailbox(account)}>
							<LogOut />
							This mailbox
						</Button>
					)}
					<Button variant="destructive" size="pill-sm" aria-describedby={labelId} onClick={() => void signOut()}>
						<LogOut />
						{several ? "All mailboxes" : "Sign out"}
					</Button>
				</div>
			)}
		</SettingRow>
	);
}

const fallbackCause = (company: string, engine: string): Record<FallbackReason, string> => ({
	auth: `${company} refused the key`,
	rate_limit: `of ${company}'s rate limit`,
	timeout: `${engine} took too long`,
	network: `${company} couldn't be reached`,
	server: `${company} had an outage`,
	other: "of an error",
});

/** "Kage answered 3 times instead, last because Jev took too long." Empty when Jev never failed. */
function fallbackLine(key: KeyStatus, company: string, engine: string): string {
	const fallbacks = key.fallbacks;
	if (!fallbacks?.count || !fallbacks.last) return "";
	const times = fallbacks.count === 1 ? "once" : `${fallbacks.count} times`;
	return ` Since this server started, Kage answered ${times} instead, last because ${fallbackCause(company, engine)[fallbacks.last.reason]}.`;
}

export type KeyHealth = "working" | "refused" | "unchecked";

export function keyHealth(key: KeyStatus): KeyHealth {
	if (key.live) return "working";
	return key.rejected ? "refused" : "unchecked";
}

function whoseKey(key: KeyStatus): string {
	return key.source === "user" ? `your key ending in ${key.hint}` : "this Raven's key";
}

function uncheckedLine(key: KeyStatus, company: string): string {
	return `Raven couldn't reach ${company} to check ${whoseKey(key)} just now. It still uses the key, and checks again in a minute.`;
}

export function jevStatusLine(status: JevStatus): string {
	if (status.source && !status.live) {
		if (status.rejected && status.kage) return `TypeSafe isn't accepting ${whoseKey(status)}, so Ask and Deep triage run on Kage, Raven's built-in engine.`;
		if (!status.rejected) return uncheckedLine(status, "TypeSafe");
	}
	const fallback = fallbackLine(status, "TypeSafe", "Jev");
	if (status.source === "user") return `Jev uses your key ending in ${status.hint}.${fallback}`;
	if (status.source === "server") return `Jev uses this Raven's key. Add your own to use your TypeSafe account instead.${fallback}`;
	if (status.kage) return "No key yet, so Ask Jev and Deep triage run on Kage, Raven's built-in engine. It runs on this server and needs no account.";
	return "Jev is off. Ask Jev uses free local rules until you add a key.";
}

export function subqStatusLine(status: JevStatus): string {
	const key = status.subq;
	const outranks = status.source === "server" && status.live ? ", even before this Raven's Jev key" : "";
	const order = answeringEngine(status) === "Jev" ? " Jev still answers Ask first, because both keys are yours." : ` SubQ answers Ask${outranks}.`;
	if (key.source && !key.live) {
		if (key.rejected) return `SubQ isn't accepting ${whoseKey(key)}, so SubQ is skipped. Check the key at console.subq.ai, or replace it.`;
		return uncheckedLine(key, "SubQ");
	}
	const fallback = fallbackLine(key, "SubQ", "SubQ");
	if (key.source === "user") return `SubQ uses your key ending in ${key.hint}. Summaries, reply drafts and the written brief are on.${order}${fallback}`;
	if (key.source === "server") return `SubQ Snap uses this Raven's key when Jev has no working key. Add your own to turn on summaries, reply drafts and the written brief.${fallback}`;
	return "No SubQ key yet. Add one to use SubQ Snap as a second engine and turn on summaries, reply drafts and the written brief.";
}

const KEY_ROWS = {
	typesafe: {
		id: "jev-key",
		company: "TypeSafe",
		console: "console.typesafe.ai",
		href: "https://console.typesafe.ai/keys",
		line: jevStatusLine,
		source: (status: JevStatus) => status.source,
		key: (status: JevStatus): KeyStatus => status,
		save: saveJevKeyAction,
		remove: removeJevKeyAction,
		saved: "Key saved. Jev now uses your TypeSafe account.",
	},
	subq: {
		id: "subq-key",
		company: "SubQ",
		console: "console.subq.ai",
		href: "https://console.subq.ai/api-keys",
		line: subqStatusLine,
		source: (status: JevStatus) => status.subq.source,
		key: (status: JevStatus): KeyStatus => status.subq,
		save: saveSubqKeyAction,
		remove: removeSubqKeyAction,
		saved: "Key saved. SubQ is on, with summaries, reply drafts and the written brief.",
	},
} as const;

const HEALTH: Record<KeyHealth, { label: string; spoken: (company: string) => string; text: string; dot: string }> = {
	working: { label: "Working", spoken: (company) => `${company} accepts it.`, text: "text-ink-2", dot: "bg-signal" },
	refused: { label: "Refused", spoken: (company) => `${company} is refusing it.`, text: "text-destructive", dot: "bg-destructive" },
	unchecked: { label: "Not checked", spoken: (company) => `Raven couldn't reach ${company} to check it.`, text: "text-ink-3", dot: "bg-transparent ring-1 ring-ink-3" },
};

export function SavedKey({ company, hint, health }: { company: string; hint: string; health: KeyHealth }) {
	const look = HEALTH[health];
	return (
		<div className="flex h-8 min-w-0 items-center gap-2 rounded-pill bg-card-nested px-3.5 ring-1 ring-border sm:max-w-sm sm:flex-1 dark:ring-glass-border">
			<span className="sr-only">{`Saved ${company} key ending in ${hint}. ${look.spoken(company)}`}</span>
			<span aria-hidden className="truncate font-mono text-[13px] tracking-[0.2em] text-ink-3">
				••••••••••••
			</span>
			<span aria-hidden className="font-mono text-[13px] text-foreground">
				{hint}
			</span>
			<span aria-hidden className={cn("ms-auto flex shrink-0 items-center gap-1.5 text-[11px]", look.text)}>
				<span className={cn("size-1.5 rounded-full", look.dot)} />
				{look.label}
			</span>
		</div>
	);
}

function EngineKeyRow({ provider }: { provider: keyof typeof KEY_ROWS }) {
	const row = KEY_ROWS[provider];
	const account = useAccount();
	const router = useRouter();
	const refreshIntegrations = useRefreshIntegrations();
	const [status, setStatus] = React.useState(account.jev);
	const [key, setKey] = React.useState("");
	const [error, setError] = React.useState<string | null>(null);
	const [pending, startTransition] = React.useTransition();
	const inputId = React.useId();
	const errorId = React.useId();
	const own = row.source(status) === "user";
	const saved = row.key(status);
	const [replacing, setReplacing] = React.useState(false);
	const editing = !own || replacing;
	const focusOnMount = React.useCallback((el: HTMLInputElement | null) => el?.focus(), []);
	const cancelReplace = () => {
		setReplacing(false);
		setKey("");
		setError(null);
	};

	const [seen, setSeen] = React.useState(account.jev);
	if (seen !== account.jev) {
		setSeen(account.jev);
		setStatus(account.jev);
	}

	function applied(next: JevStatus, message: string) {
		setStatus(next);
		setKey("");
		setError(null);
		setReplacing(false);
		toast.success(message);
		void refreshIntegrations();
		// Server-rendered parts (the Overview's live dot) read the session again.
		router.refresh();
	}

	function save(event: React.FormEvent) {
		event.preventDefault();
		startTransition(async () => {
			const result = await row.save(account.key, key);
			if (result.ok) applied(result.data, row.saved);
			else setError(result.error);
		});
	}

	function remove() {
		startTransition(async () => {
			const result = await row.remove(account.key);
			if (result.ok) applied(result.data, "Key removed from this device.");
			else setError(result.error);
		});
	}

	return (
		<SettingRow id={row.id} layout="stack">
			{(labelId) => (
				<div className="flex flex-col gap-3">
					<p className="flex items-center gap-2 text-[13px] text-ink-2">
						<KeyRound className="size-3.5 shrink-0" aria-hidden />
						<span aria-live="polite">{row.line(status)}</span>
					</p>
					<form onSubmit={save} className="flex flex-col gap-2 sm:flex-row sm:items-center">
						{!editing && saved.hint && <SavedKey company={row.company} hint={saved.hint} health={keyHealth(saved)} />}
						{editing && (
							<>
								<label htmlFor={inputId} className="sr-only">
									{row.company} API key
								</label>
								<Input
									ref={replacing ? focusOnMount : undefined}
									id={inputId}
									type="password"
									value={key}
									onChange={(e) => {
										setKey(e.target.value);
										setError(null);
									}}
									onKeyDown={(e) => {
										if (e.key !== "Escape" || !replacing) return;
										e.stopPropagation();
										cancelReplace();
									}}
									placeholder={own ? `Paste a new key to replace the one ending in ${saved.hint}` : `Paste your ${row.company} key`}
									autoComplete="off"
									spellCheck={false}
									aria-describedby={error ? `${labelId} ${errorId}` : labelId}
									aria-invalid={error ? true : undefined}
									className="h-8 rounded-pill px-3.5 font-mono sm:max-w-sm"
								/>
							</>
						)}
						<div className="flex gap-2">
							{editing ? (
								<Button type="submit" variant="surface" size="pill-sm" disabled={pending || !key.trim()}>
									{pending ? "Checking…" : "Save key"}
								</Button>
							) : (
								<Button type="button" variant="surface" size="pill-sm" disabled={pending} onClick={() => setReplacing(true)}>
									Replace
								</Button>
							)}
							{replacing && (
								<Button type="button" variant="ghost" size="pill-sm" disabled={pending} onClick={cancelReplace}>
									Cancel
								</Button>
							)}
							{own && !replacing && (
								<Button type="button" variant="destructive" size="pill-sm" disabled={pending} onClick={remove}>
									Remove
								</Button>
							)}
						</div>
					</form>
					{error && (
						<p id={errorId} role="alert" className="text-[13px] text-destructive">
							{error}
						</p>
					)}
					<p className="text-[12px] text-ink-2">
						Get a key at{" "}
						<a href={row.href} target="_blank" rel="noreferrer" className="text-signal-ink underline-offset-2 hover:underline dark:text-signal">
							{row.console}
						</a>
						. Raven checks it once with a free call before saving.
					</p>
				</div>
			)}
		</SettingRow>
	);
}

/** Fixed format, UTC: the same string on server and client. */
function buildLabel(): string {
	const stamp = Number(process.env.BUILD_STAMP);
	if (!Number.isFinite(stamp) || stamp <= 0) return "development";
	return `${new Date(stamp).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function BuildRow() {
	return (
		<SettingRow id="build">
			{(labelId) => (
				<div className="flex flex-col items-end gap-1">
					<Button variant="surface" size="pill-sm" aria-describedby={labelId} onClick={() => requestChangelogOpen()}>
						<span className="font-mono tabular">v{APP_VERSION}</span>
					</Button>
					<span className="font-mono text-[11px] text-ink-2 tabular">
						{process.env.NODE_ENV === "production" ? buildLabel() : "dev server"}
					</span>
				</div>
			)}
		</SettingRow>
	);
}

const SNIPPET_LINES = 3;

function WhatsNewRow() {
	const latest = useReleases()[0];
	return (
		<SettingRow id="whats-new" layout="stack">
			{(labelId) =>
				latest ? (
					<div aria-labelledby={labelId} role="group" className="flex flex-col gap-3">
						<p className="font-mono text-[11px] text-ink-2 tabular">
							v{latest.version}
							{latest.date && ` · ${latest.date}`}
						</p>
						<EntryList entries={latest.entries.slice(0, SNIPPET_LINES)} />
						<Button variant="surface" size="pill-sm" className="w-fit" onClick={() => requestChangelogOpen()}>
							Full changelog
							{latest.entries.length > SNIPPET_LINES && ` (+${latest.entries.length - SNIPPET_LINES} more)`}
						</Button>
					</div>
				) : (
					<p className="text-[13px] text-ink-2">No releases yet.</p>
				)
			}
		</SettingRow>
	);
}

function PrivacyRow() {
	return (
		<SettingRow id="privacy">
			{(labelId) => (
				<Button variant="surface" size="pill-sm" aria-describedby={labelId} nativeButton={false} render={<Link href="/privacy" />}>
					Read it
				</Button>
			)}
		</SettingRow>
	);
}

function SourceRow() {
	return (
		<SettingRow id="source">
			{(labelId) => (
				<Button
					variant="surface"
					size="pill-sm"
					aria-describedby={labelId}
					nativeButton={false}
					render={<a href={SOURCE_URL} target="_blank" rel="noreferrer" />}
				>
					View on GitHub
					<ExternalLink />
				</Button>
			)}
		</SettingRow>
	);
}

function ResetAllRow() {
	const any = usePrefsStore((s) => Object.keys(s.overrides).length > 0);
	return (
		<SettingRow id="reset-all">
			{(labelId) => (
				<Button
					variant="surface"
					size="pill-sm"
					disabled={!any}
					aria-describedby={labelId}
					onClick={() => resetWithUndo(undefined, "All settings reset")}
				>
					Reset all
				</Button>
			)}
		</SettingRow>
	);
}

/* ─── Tour & Voice ───────────────────────────────────────────────────── */

const VOICE_OPTIONS = TOUR_VOICES.map((v) => ({ value: v, label: VOICE_LABELS[v] }));

/** Not a pref: the accent rides the synced tour record, so Reset All leaves it alone. */
function TourVoiceRow() {
	const voice = useTourStateStore((s) => s.tour.voice);
	const pick = (next: TourVoice) => {
		setTourVoice(next);
		playStepAudio(next, "welcome"); // a sample; silent when narration is off
	};
	return (
		<SettingRow
			id="tour-voice"
			layout="wide"
			modified={voice !== DEFAULT_TOUR_STATE.voice}
			onReset={() => setTourVoice(DEFAULT_TOUR_STATE.voice)}
		>
			{(labelId) => <Segmented value={voice} options={VOICE_OPTIONS} onChange={pick} labelledBy={labelId} />}
		</SettingRow>
	);
}

function TourReplayRow() {
	const skipped = useTourStateStore((s) => s.tour.skipped);
	return (
		<SettingRow id="tour-replay">
			{(labelId) => (
				<Button
					variant="surface"
					size="pill-sm"
					aria-describedby={labelId}
					onClick={() => (skipped ? requestTourResume() : requestTourRestart())}
				>
					{skipped ? "Resume" : "Start"}
				</Button>
			)}
		</SettingRow>
	);
}

/* ─── Registry ───────────────────────────────────────────────────────── */

const SWIPE_OPTIONS = [
	{ value: "archive", label: "Archive" },
	{ value: "trash", label: "Trash" },
	{ value: "read", label: "Read" },
	{ value: "none", label: "Nothing" },
] as const;

const ROWS: Record<string, React.ComponentType> = {
	theme: ThemeRow,
	"ui-size": () => (
		<PrefSegmentedRow
			id="ui-size"
			pref="appearance.uiSize"
			options={[
				{ value: "default", label: "Default" },
				{ value: "large", label: "Large" },
				{ value: "larger", label: "Larger" },
			]}
		/>
	),
	density: () => (
		<PrefSegmentedRow
			id="density"
			pref="appearance.density"
			options={[
				{ value: "comfortable", label: "Comfortable" },
				{ value: "compact", label: "Compact" },
			]}
		/>
	),
	motion: () => (
		<PrefSegmentedRow
			id="motion"
			pref="appearance.motion"
			options={[
				{ value: "system", label: "System" },
				{ value: "reduce", label: "Reduce" },
			]}
		/>
	),
	transparency: () => <PrefSwitchRow id="transparency" pref="appearance.reduceTransparency" />,
	"ask-pill": () => <PrefSwitchRow id="ask-pill" pref="appearance.askPill" />,
	"local-weather": LocalWeatherRow,
	"temperature-unit": TemperatureUnitRow,
	"life-cards": LifeCardsRow,
	"remote-images": () => <PrefSwitchRow id="remote-images" pref="mail.remoteImages" />,
	"force-dark": () => <PrefSwitchRow id="force-dark" pref="mail.forceDark" />,
	preload: () => <PrefSwitchRow id="preload" pref="mail.preload" />,
	threading: () => <PrefSwitchRow id="threading" pref="mail.threading" />,
	"links-panel": () => <PrefSwitchRow id="links-panel" pref="mail.linksPanel" />,
	"split-inbox": () => <PrefSwitchRow id="split-inbox" pref="mail.splitInbox" />,
	"split-tabs": SplitTabsRow,
	undo: UndoRow,
	"undo-send": UndoSendRow,
	"swipe-right": () => (
		<PrefSegmentedRow id="swipe-right" pref="mail.swipeRight" options={SWIPE_OPTIONS} />
	),
	"swipe-left": () => (
		<PrefSegmentedRow id="swipe-left" pref="mail.swipeLeft" options={SWIPE_OPTIONS} />
	),
	signature: SignatureRow,
	blocked: BlockedSendersRow,
	"rules-list": RulesListRow,
	"rules-new": NewRuleRow,
	"rules-activity": RuleActivityRow,
	"mail-layout": MailLayoutRow,
	"email-links": EmailLinksRow,
	"notify-kinds": NotifyKindsRow,
	"banner-position": BannerPositionRow,
	"system-notifications": SystemNotificationsRow,
	"hide-on-lock": () => <PrefSwitchRow id="hide-on-lock" pref="notify.hideOnLock" />,
	"focus-refetch": () => <PrefSwitchRow id="focus-refetch" pref="sync.focusRefetch" />,
	freshness: () => (
		<PrefSegmentedRow
			id="freshness"
			pref="sync.freshness"
			options={[
				{ value: "live", label: "Live" },
				{ value: "balanced", label: "Balanced" },
				{ value: "saver", label: "Saver" },
			]}
		/>
	),
	"offline-cache": OfflineCacheRow,
	"clear-cache": ClearCacheRow,
	"single-key": () => <PrefSwitchRow id="single-key" pref="keyboard.singleKey" />,
	"shortcut-list": ShortcutListRow,
	"tour-voice": TourVoiceRow,
	"tour-narration": () => <PrefSwitchRow id="tour-narration" pref="tour.narration" />,
	"tour-replay": TourReplayRow,
	identity: IdentityRow,
	"sign-out": SignOutRow,
	"jev-key": () => <EngineKeyRow provider="typesafe" />,
	"subq-key": () => <EngineKeyRow provider="subq" />,
	"delete-data": DeleteDataRow,
	build: BuildRow,
	updates: UpdatesRow,
	"whats-new": WhatsNewRow,
	"raven-server": RavenServerRow,
	privacy: PrivacyRow,
	source: SourceRow,
	"reset-all": ResetAllRow,
};

/** Consecutive entries sharing a card title become one card. */
function byCard(entries: SettingEntry[]): { title: string; entries: SettingEntry[] }[] {
	const cards: { title: string; entries: SettingEntry[] }[] = [];
	for (const entry of entries) {
		const last = cards.at(-1);
		if (last?.title === entry.card) last.entries.push(entry);
		else cards.push({ title: entry.card, entries: [entry] });
	}
	return cards;
}

export function SettingRows({ entries }: { entries: SettingEntry[] }) {
	return entries.map((entry) => {
		const Row = ROWS[entry.id];
		return Row ? <Row key={entry.id} /> : null;
	});
}

export function SectionBody({ section }: { section: SectionId }) {
	const bridge = useAndroidBridge();
	return (
		<div className="space-y-4">
			{section === "appearance" && <AppearancePreview />}
			{byCard(sectionEntries(section, bridge)).map((card) => (
				<SettingsCard key={card.title} title={card.title}>
					<SettingRows entries={card.entries} />
				</SettingsCard>
			))}
		</div>
	);
}
