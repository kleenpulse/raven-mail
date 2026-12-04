import { afterEach, describe, expect, test } from "bun:test";
import { bindAccount, unbindAccount } from "@/lib/account-bind";
import type { MailSummary } from "@/lib/mail/types";
import { announceArrivals, forgetOtherMail, forgetUnread, noteUnread, onOtherArrivals, otherMailNews, resumeWatching, settleLeaving, stopWatching, useOtherMail, type OtherArrivals } from "./other-mail";

const work = { key: "k-work", email: "me@work.example" };
const home = { key: "k-home", email: "me@home.example" };
const mail = (uid: string) => ({ uid, subject: `Subject ${uid}` }) as MailSummary;

afterEach(() => {
	forgetOtherMail();
	unbindAccount();
});

describe("mail in the mailboxes that are not on screen", () => {
	test("arrivals are counted per mailbox and handed to whoever listens", () => {
		const heard: OtherArrivals[] = [];
		const stop = onOtherArrivals((news) => heard.push(news));
		announceArrivals({ mailbox: work, messages: [mail("8"), mail("7")] });
		announceArrivals({ mailbox: work, messages: [mail("9")] });
		announceArrivals({ mailbox: home, messages: [mail("3")] });
		stop();
		announceArrivals({ mailbox: home, messages: [mail("4")] });
		expect(heard.map((n) => `${n.mailbox.key}:${n.messages.map((m) => m.uid).join("+")}`)).toEqual(["k-work:8+7", "k-work:9", "k-home:3"]);
		expect(useOtherMail.getState().fresh).toEqual({ "k-work": 3, "k-home": 2 });
	});

	test("an empty batch is no news", () => {
		const heard: OtherArrivals[] = [];
		const stop = onOtherArrivals((news) => heard.push(news));
		announceArrivals({ mailbox: work, messages: [] });
		stop();
		expect(heard).toEqual([]);
		expect(useOtherMail.getState().fresh).toEqual({});
	});

	test("opening a mailbox clears its news and leaves its unread count", () => {
		announceArrivals({ mailbox: work, messages: [mail("8")] });
		announceArrivals({ mailbox: home, messages: [mail("3")] });
		noteUnread(work.key, 12);
		bindAccount(work.key);
		expect(useOtherMail.getState().fresh).toEqual({ "k-home": 1 });
		expect(useOtherMail.getState().unread).toEqual({ "k-work": 12 });
	});

	test("news counts only for mailboxes other than the open one", () => {
		expect(otherMailNews({ fresh: { "k-work": 2 } }, "k-home")).toBe(true);
		expect(otherMailNews({ fresh: { "k-work": 2 } }, "k-work")).toBe(false);
		expect(otherMailNews({ fresh: {} }, "k-home")).toBe(false);
	});

	test("the same unread count does not make a new state", () => {
		noteUnread(work.key, 4);
		const before = useOtherMail.getState();
		noteUnread(work.key, 4);
		expect(useOtherMail.getState()).toBe(before);
	});

	test("a mailbox that goes back on screen loses its unread count and keeps its news", () => {
		noteUnread(work.key, 4);
		announceArrivals({ mailbox: work, messages: [mail("8")] });
		forgetUnread(work.key);
		expect(useOtherMail.getState()).toMatchObject({ unread: {}, fresh: { "k-work": 1 } });
	});

	test("a mailbox that is being signed out stays unwatched until the list of mailboxes no longer has it", () => {
		stopWatching(work.key);
		stopWatching(work.key);
		expect(useOtherMail.getState().leaving).toEqual([work.key]);
		forgetOtherMail(work.key);
		settleLeaving([home.key, work.key]);
		expect(useOtherMail.getState().leaving).toEqual([work.key]);
		settleLeaving([home.key]);
		expect(useOtherMail.getState().leaving).toEqual([]);
	});

	test("a sign-out that failed puts the mailbox back under watch", () => {
		stopWatching(work.key);
		resumeWatching(work.key);
		expect(useOtherMail.getState().leaving).toEqual([]);
	});

	test("a mailbox can be forgotten alone, or all at once", () => {
		noteUnread(work.key, 4);
		noteUnread(home.key, 1);
		announceArrivals({ mailbox: work, messages: [mail("8")] });
		forgetOtherMail(work.key);
		expect(useOtherMail.getState()).toMatchObject({ unread: { "k-home": 1 }, fresh: {} });
		forgetOtherMail();
		expect(useOtherMail.getState()).toMatchObject({ unread: {}, fresh: {} });
	});
});
