export const ACCOUNT_HEADER = "x-raven-account";
export const ACCOUNT_PARAM = "acct";

export function withAccount(account: string, headers: Record<string, string> = {}): Record<string, string> {
	return { ...headers, [ACCOUNT_HEADER]: account };
}

export const MAX_MAILBOXES = 5;
