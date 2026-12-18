"use client";

import Link from "next/link";
import { cleanAddress, personLink } from "@/lib/people/link";
import { cn } from "@/lib/utils";

export function SenderName({ name, address }: { name?: string; address: string }) {
	const label = name || address;
	const clean = cleanAddress(address);
	const base = "truncate text-[15px] font-medium text-foreground";
	if (!clean) return <span className={base}>{label}</span>;
	return (
		<Link
			href={personLink(clean)}
			aria-label={`${label}, open their page`}
			className={cn(base, "rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring")}
		>
			{label}
		</Link>
	);
}
