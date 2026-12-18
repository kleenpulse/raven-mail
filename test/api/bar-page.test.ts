import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import BarPage from "@/app/bar/page";
import { sessionKey } from "@/lib/server/session-key";
import { makeSession, signIn } from "../helpers/session";
import { cookieState } from "../state";

type Rendered = { props: { account: { key: string; email: string } | null } };

beforeEach(() => {
	cookieState.clear();
});

afterEach(() => {
	delete process.env.RAVEN_DESKTOP_BUILD;
	cookieState.clear();
});

describe("the /bar page", () => {
	test("is not found on the web, signed in or not", async () => {
		await expect(BarPage()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
		signIn();
		await expect(BarPage()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
		process.env.RAVEN_DESKTOP_BUILD = "";
		await expect(BarPage()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
	});

	test("in the desktop app with no mailbox signed in, it gets no mailbox", async () => {
		process.env.RAVEN_DESKTOP_BUILD = "1";
		const page = (await BarPage()) as Rendered;
		expect(page.props.account).toBeNull();
	});

	test("in the desktop app it gets the mailbox's key and address, and nothing else of the session", async () => {
		process.env.RAVEN_DESKTOP_BUILD = "1";
		const session = signIn(makeSession({ email: "me@home.example", password: "hunter2-not-for-the-page" }));
		const page = (await BarPage()) as Rendered;
		expect(page.props.account).toEqual({ key: sessionKey(session), email: "me@home.example" });
		expect(JSON.stringify(page.props)).not.toContain(session.password);
	});
});
