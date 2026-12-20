"use client";

import * as React from "react";
import { CalendarClock, Clock, ListChecks, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tip } from "@/components/ui/tooltip";
import { useScheduled } from "@/hooks/use-scheduled";
import { sendAtLabel, sendAtLabelWithZone, sendAtPresets } from "@/lib/scheduled/when";
import { showScheduled } from "@/lib/store/scheduled-ui";

export const SEND_LATER_PROMISE =
	"Raven sends it from this computer, so Raven must be running at that time. Closing the window is fine while Raven stays in the tray.";
export const SEND_LATER_IF_CLOSED =
	"If Raven has quit or the computer is asleep, it goes when Raven next runs. If that is more than an hour late, Raven asks you first.";

function localInput(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function SendAtForm({ confirm, onPick }: { confirm: string; onPick: (at: Date) => void }) {
	const id = React.useId();
	const [openedAt] = React.useState(() => new Date());
	const [value, setValue] = React.useState(() => {
		const tomorrow = sendAtPresets(openedAt).find((preset) => preset.id === "tomorrow");
		return localInput(tomorrow?.at ?? openedAt);
	});
	const picked = value ? new Date(value) : null;
	const valid = Boolean(picked && Number.isFinite(picked.getTime()) && picked.getTime() > openedAt.getTime());

	return (
		<>
			<label htmlFor={id} className="sr-only">
				Date and time
			</label>
			<Input
				id={id}
				type="datetime-local"
				value={value}
				min={localInput(openedAt)}
				onChange={(e) => setValue(e.target.value)}
				className="h-11 rounded-pill px-4"
			/>
			<p role="status" className="px-1 text-[12px] text-ink-2">
				{valid && picked ? `Sends ${sendAtLabelWithZone(picked, openedAt)}.` : "Pick a time in the future."}
			</p>
			<p className="px-1 text-[12px] leading-relaxed text-ink-2">
				{SEND_LATER_PROMISE} {SEND_LATER_IF_CLOSED}
			</p>
			<DialogFooter className="-mx-5 -mb-5 rounded-b-[24px] px-5">
				<DialogClose render={<Button variant="surface" size="pill-sm" />}>Cancel</DialogClose>
				<Button
					size="pill-sm"
					disabled={!valid}
					onClick={() => {
						if (picked && picked.getTime() > Date.now()) onPick(picked);
					}}
				>
					{confirm}
				</Button>
			</DialogFooter>
		</>
	);
}

export function SendAtDialog({
	open,
	onOpenChange,
	title = "Send later",
	confirm = "Schedule",
	onPick,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title?: string;
	confirm?: string;
	onPick: (at: Date) => void;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="rounded-[24px] p-5 sm:max-w-sm">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>Pick when this message goes out.</DialogDescription>
				</DialogHeader>
				<SendAtForm
					confirm={confirm}
					onPick={(at) => {
						onPick(at);
						onOpenChange(false);
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}

export function SendLaterMenu({ disabled, busy, onPick }: { disabled?: boolean; busy?: boolean; onPick: (at: Date) => void }) {
	const [picking, setPicking] = React.useState(false);
	const [now, setNow] = React.useState(() => new Date());
	const { data: scheduled } = useScheduled();
	const count = scheduled?.length ?? 0;

	return (
		<>
			<DropdownMenu onOpenChange={(open) => open && setNow(new Date())}>
				<Tip
					label="Send later"
					render={
						<DropdownMenuTrigger
							render={
								<Button
									variant="surface"
									size="icon"
									aria-label="Send later"
									disabled={disabled}
									className="rounded-full text-ink-2 hover:text-foreground"
								/>
							}
						/>
					}
				>
					{busy ? <LoaderCircle className="animate-spin" /> : <Clock />}
				</Tip>
				<DropdownMenuContent align="start" className="w-72">
					<DropdownMenuGroup>
						<DropdownMenuLabel>Send later</DropdownMenuLabel>
						<p className="px-1.5 pb-1.5 text-[12px] leading-snug text-ink-2">{SEND_LATER_PROMISE}</p>
						{sendAtPresets(now).map((preset) => (
							<DropdownMenuItem key={preset.id} className="justify-between gap-2.5" onClick={() => onPick(preset.at)}>
								<span className="flex items-center gap-2.5">
									<Clock className="size-4 text-ink-2" />
									{preset.label}
								</span>
								<span className="font-mono text-[11px] text-ink-2 tabular">{sendAtLabel(preset.at, now)}</span>
							</DropdownMenuItem>
						))}
						<DropdownMenuItem className="gap-2.5" onClick={() => setPicking(true)}>
							<CalendarClock className="size-4 text-ink-2" />
							Pick a time…
						</DropdownMenuItem>
					</DropdownMenuGroup>
					{count > 0 && (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem className="gap-2.5" onClick={() => showScheduled()}>
								<ListChecks className="size-4 text-ink-2" />
								See scheduled messages ({count})
							</DropdownMenuItem>
						</>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			<SendAtDialog open={picking} onOpenChange={setPicking} onPick={onPick} />
		</>
	);
}
