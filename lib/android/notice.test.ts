import { describe, expect, test } from "bun:test";
import { newMailNotice, pathForNewMail } from "../../desktop/bridge";
import { androidNotice, MAX_NOTICE_ITEMS } from "./notice";

const ACCOUNT = "AAAAAAAAAAAAAAAAAAAAAA";
const mailbox = { account: ACCOUNT, label: "me@example.com" };
const one = [{ uid: "41", from: "Ada", subject: "Lunch on Friday?" }];
const three = [
	{ uid: "44", from: "Ada", subject: "Lunch on Friday?" },
	{ uid: "43", from: "Bo", subject: "Invoice" },
	{ uid: "42", from: "Ada", subject: "Re: Lunch" },
];

describe("androidNotice", () => {
	test("uses the same words as the desktop notice", () => {
		for (const items of [one, three, [{ uid: "9", from: "", subject: "" }]]) {
			for (const named of [true, false]) {
				const notice = androidNotice(items, mailbox, named)!;
				expect({ title: notice.title, body: notice.body }).toEqual(newMailNotice(items, named ? mailbox : undefined));
			}
		}
	});

	test("one mail opens that message in its mailbox", () => {
		const notice = androidNotice(one, mailbox, false)!;
		expect(notice.path).toBe(pathForNewMail(one, mailbox));
		expect(notice.path).toBe(`/mail?folder=INBOX&uid=41&acct=${ACCOUNT}`);
		expect(notice.uids).toEqual(["41"]);
	});

	test("several mails open the mailbox's Inbox", () => {
		const notice = androidNotice(three, mailbox, true)!;
		expect(notice.path).toBe(`/mail?acct=${ACCOUNT}`);
		expect(notice.uids).toEqual(["44", "43", "42"]);
	});

	test("the tag is the mailbox plus its newest message, so one mail makes one notice", () => {
		expect(androidNotice(three, mailbox, true)!.tag).toBe(`raven:${ACCOUNT}:44`);
		expect(androidNotice(three, mailbox, false)!.tag).toBe(androidNotice(three.slice(0, 1), mailbox, true)!.tag);
	});

	test("nothing new makes no notice, and a flood is capped", () => {
		expect(androidNotice([], mailbox, true)).toBeNull();
		const flood = Array.from({ length: MAX_NOTICE_ITEMS + 20 }, (_, i) => ({ uid: String(500 - i), from: "Ada", subject: "Hi" }));
		expect(androidNotice(flood, mailbox, false)!.uids).toHaveLength(MAX_NOTICE_ITEMS);
	});
});
