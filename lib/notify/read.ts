import { ravenAndroid } from "@/lib/android/bridge";
import { MAX_NOTIFY, ravenDesktop } from "@/lib/desktop/bridge";
import { closeWebNotices } from "@/lib/notify/web";

export function noticesRead(account: string, folder: string, uids: readonly string[]): void {
	if (folder !== "INBOX" || uids.length === 0) return;
	const android = ravenAndroid();
	if (android) {
		for (let i = 0; i < uids.length; i += MAX_NOTIFY) android.read(account, uids.slice(i, i + MAX_NOTIFY));
		return;
	}
	const desktop = ravenDesktop();
	if (!desktop) return closeWebNotices(account, uids);
	for (let i = 0; i < uids.length; i += MAX_NOTIFY) desktop.newMailRead?.(uids.slice(i, i + MAX_NOTIFY), account);
}
