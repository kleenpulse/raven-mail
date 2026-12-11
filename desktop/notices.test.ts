import { describe, expect, mock, test } from "bun:test";
import { createNoticeBook } from "./notices";

const notice = () => ({ close: mock(() => {}) });
const work = "a914AqywLh1lHeV4gfVZQ0";
const home = "b914AqywLh1lHeV4gfVZQ0";

describe("the notice book", () => {
	test("reading a message closes its notification", () => {
		const book = createNoticeBook();
		const one = notice();
		book.add(one, { account: work, uids: ["9"] });
		expect(book.read(work, ["9"])).toBe(1);
		expect(one.close).toHaveBeenCalledTimes(1);
		expect(book.size).toBe(0);
	});

	test("a notification for several messages waits until all of them are read", () => {
		const book = createNoticeBook();
		const many = notice();
		book.add(many, { account: work, uids: ["9", "8", "7"] });
		book.read(work, ["9"]);
		book.read(work, ["8", "1"]);
		expect(many.close).not.toHaveBeenCalled();
		book.read(work, ["7"]);
		expect(many.close).toHaveBeenCalledTimes(1);
	});

	test("the same uid in another mailbox leaves it alone", () => {
		const book = createNoticeBook();
		const one = notice();
		book.add(one, { account: work, uids: ["9"] });
		expect(book.read(home, ["9"])).toBe(0);
		expect(one.close).not.toHaveBeenCalled();
	});

	test("with one mailbox the notification names none, and any read matches", () => {
		const book = createNoticeBook();
		const one = notice();
		book.add(one, { uids: ["9"] });
		book.read(work, ["9"]);
		expect(one.close).toHaveBeenCalledTimes(1);
	});

	test("notifications about other things are never closed by reading", () => {
		const book = createNoticeBook();
		const update = notice();
		book.add(update);
		book.read(work, ["9"]);
		expect(update.close).not.toHaveBeenCalled();
		expect(book.size).toBe(1);
	});

	test("a forgotten notification is not closed again", () => {
		const book = createNoticeBook();
		const one = notice();
		book.add(one, { account: work, uids: ["9"] });
		book.forget(one);
		book.read(work, ["9"]);
		expect(one.close).not.toHaveBeenCalled();
	});

	test("keeps only the newest ones", () => {
		const book = createNoticeBook(2);
		const [a, b, c] = [notice(), notice(), notice()];
		book.add(a, { account: work, uids: ["1"] });
		book.add(b, { account: work, uids: ["2"] });
		book.add(c, { account: work, uids: ["3"] });
		expect(book.size).toBe(2);
		book.read(work, ["1", "2", "3"]);
		expect(a.close).not.toHaveBeenCalled();
		expect(b.close).toHaveBeenCalledTimes(1);
		expect(c.close).toHaveBeenCalledTimes(1);
	});
});
