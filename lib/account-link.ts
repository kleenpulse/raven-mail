import { ACCOUNT_PARAM } from "@/lib/account-request";

const BASE = "http://raven.invalid";

export function splitAccountLink(path: string): { account: string | null; path: string } {
	let url: URL;
	try {
		url = new URL(path, BASE);
	} catch {
		return { account: null, path };
	}
	if (url.origin !== BASE || !url.searchParams.has(ACCOUNT_PARAM)) return { account: null, path };
	const account = url.searchParams.get(ACCOUNT_PARAM);
	url.searchParams.delete(ACCOUNT_PARAM);
	return { account, path: `${url.pathname}${url.search}${url.hash}` };
}
