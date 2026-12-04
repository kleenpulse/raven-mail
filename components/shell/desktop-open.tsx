"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAccounts } from "@/components/providers/account-provider";
import { splitAccountLink } from "@/lib/account-link";
import { isAppPath, ravenDesktop } from "@/lib/desktop/bridge";

/** In the desktop app, goes where a clicked notification points, without reloading the page. */
export function DesktopOpen() {
	const router = useRouter();
	const { switchTo } = useAccounts();
	React.useEffect(() => {
		return ravenDesktop()?.onOpen((path) => {
			if (!isAppPath(path)) return;
			const link = splitAccountLink(path);
			if (link.account === null) router.push(path);
			else switchTo(link.account, link.path);
		});
	}, [router, switchTo]);
	return null;
}
