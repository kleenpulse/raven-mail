import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CHECK_EVERY_MS } from "@/desktop/update-policy";
import { MAX_MAILBOXES } from "@/lib/account-request";
import { ANDROID_CHECK_MINUTES } from "@/lib/android/bridge";
import { KEEP_BACKUPS } from "@/lib/db/local";
import { EVENT_KEEP } from "@/lib/integrations/repo";
import { PREVIEW_MAX } from "@/lib/integrations/types";
import { SENDER_POOL } from "@/lib/jev/ask/plan";
import { RANK_POOL } from "@/lib/jev/ask/rank";
import { ATTACHMENT_TTL_MS } from "@/lib/mail/attachment-cache";
import { toPreview } from "@/lib/mail/mime";
import { SNAPSHOT_TTL_MS } from "@/lib/mail/snapshot";
import { PRIVACY_FACTS } from "@/lib/privacy";
import { PERSIST_MAX_AGE } from "@/lib/query-persist";
import { NOTABLE_KEPT } from "@/lib/rules/events-repo";
import { RUN_RECENT } from "@/lib/rules/types";
import { SESSION_MAX_AGE_S } from "@/lib/session";
import { MAX_MESSAGES } from "@/lib/subq/thread";

const DAY_S = 24 * 60 * 60;

describe("the privacy page", () => {
	test("quotes the numbers the code uses", () => {
		expect(PRIVACY_FACTS).toEqual({
			cookieDays: SESSION_MAX_AGE_S / DAY_S,
			savedMailDays: PERSIST_MAX_AGE / DAY_S / 1000,
			mailboxes: MAX_MAILBOXES,
			overviewSeconds: SNAPSHOT_TTL_MS / 1000,
			attachmentMinutes: ATTACHMENT_TTL_MS / 60_000,
			previewLetters: toPreview("a".repeat(5000)).replace("…", "").length,
			askContacts: SENDER_POOL,
			askMessages: RANK_POOL,
			threadMessages: MAX_MESSAGES,
			sharedPreviewLetters: PREVIEW_MAX,
			activityRows: EVENT_KEEP,
			ruleRows: NOTABLE_KEPT,
			ruleTestMessages: RUN_RECENT,
			phoneMinutes: ANDROID_CHECK_MINUTES,
			phoneCopyHours: 24,
			updateHours: CHECK_EVERY_MS / 3_600_000,
			desktopCopies: KEEP_BACKUPS,
		});
	});

	test("quotes how long the phone keeps a file it opened in another app", () => {
		const kotlin = readFileSync(path.resolve(import.meta.dir, "../android/native/app/src/main/java/io/github/kleenpulse/raven/Files.kt"), "utf8");
		expect(kotlin).toContain(`KEEP_MS = ${PRIVACY_FACTS.phoneCopyHours}L * 60 * 60 * 1000`);
	});
});

describe("the store text", () => {
	const text = readFileSync(path.resolve(import.meta.dir, "../android/STORE.md"), "utf8").replaceAll("\r\n", "\n");
	const part = (title: string) => (text.split(`\n## ${title}\n`)[1] ?? "").split("\n## ")[0]!.trim();

	test("fits the store's limits", () => {
		for (const [title, max] of [["Name", 30], ["Short description", 80], ["Full description", 4000]] as const) {
			expect(part(title).length).toBeGreaterThan(0);
			expect(part(title).length).toBeLessThanOrEqual(max);
		}
	});

	test("says that a hosted server gets the password", () => {
		expect(part("Full description")).toContain("your mail password passes through it");
		expect(part("Full description")).toContain(`about every ${ANDROID_CHECK_MINUTES} minutes`);
	});
});
