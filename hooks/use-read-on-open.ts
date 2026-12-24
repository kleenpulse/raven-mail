"use client";

import * as React from "react";
import { useSetFlags } from "@/hooks/use-mail";
import type { MailMessage } from "@/lib/mail/types";

export function useReadOnOpen(folder: string, message: Pick<MailMessage, "uid" | "flags"> | undefined): void {
	const { mutate } = useSetFlags({ quiet: true });
	const marked = React.useRef<string | null>(null);

	React.useEffect(() => {
		if (!message || message.flags.seen || marked.current === message.uid) return;
		marked.current = message.uid;
		mutate({ folder, uids: [message.uid], seen: true });
	}, [message, folder, mutate]);
}
