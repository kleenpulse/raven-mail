import { ACCOUNT_PARAM } from "@/lib/account-request";
import { noticeText, type NoticeItem } from "@/lib/notify/text";

export const MAX_NOTICE_ITEMS = 50;

export type AndroidMailbox = { account: string; label: string };

export type AndroidNotice = {
	title: string;
	body: string;
	tag: string;
	path: string;
	account: string;
	uids: string[];
};

export function androidNotice(items: readonly NoticeItem[], mailbox: AndroidMailbox, named: boolean): AndroidNotice | null {
	const shown = items.slice(0, MAX_NOTICE_ITEMS);
	const [newest] = shown;
	if (!newest) return null;
	const { title, body } = noticeText(shown, named ? mailbox.label : undefined);
	const query = new URLSearchParams(shown.length === 1 ? { folder: "INBOX", uid: newest.uid } : {});
	query.set(ACCOUNT_PARAM, mailbox.account);
	return {
		title,
		body,
		tag: `raven:${mailbox.account}:${newest.uid}`,
		path: `/mail?${query}`,
		account: mailbox.account,
		uids: shown.map((item) => item.uid),
	};
}
