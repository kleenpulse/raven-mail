"use client";

import * as React from "react";
import { useAsk } from "@/components/jev/use-ask";
import { useAccount, useAccounts } from "@/components/providers/account-provider";
import { ravenDesktop } from "@/lib/desktop/bridge";

export function DesktopAsk() {
	const ask = useAsk();
	const { key } = useAccount();
	const { switchTo } = useAccounts();
	React.useEffect(() => {
		const desktop = ravenDesktop()?.ask;
		if (!desktop) return;
		let mounted = true;
		const take = () => {
			void desktop
				.take(key)
				.then((handoff) => {
					if (!mounted || !handoff) return;
					if ("question" in handoff) void ask(handoff.question);
					else switchTo(handoff.account);
				})
				.catch(() => undefined);
		};
		take();
		const stop = desktop.onAsk(take);
		return () => {
			mounted = false;
			stop();
		};
	}, [ask, key, switchTo]);
	return null;
}
