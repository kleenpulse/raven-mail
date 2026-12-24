import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { deleteMessagesAction, moveMessagesAction, setFlagsAction } from "@/lib/actions/mail";
import { deleteMessages, moveMessages, moveWithUids, setFlags } from "@/lib/mail/imap";
import { MailInterruptedError } from "@/lib/mail/refused";
import { getSnapshot } from "@/lib/mail/snapshot";
import { sessionKey } from "@/lib/server/session-key";
import { startImapServer } from "@/test/helpers/imap-server";
import { signIn } from "@/test/helpers/session";

const plain = await startImapServer({ capabilities: "IMAP4rev1 UIDPLUS SPECIAL-USE" });
const mover = await startImapServer({ capabilities: "IMAP4rev1 UIDPLUS SPECIAL-USE MOVE" });
const strict = await startImapServer({ capabilities: "IMAP4rev1 UIDPLUS", permanentFlags: "\\Seen \\Deleted" });
const servers = [plain, mover, strict];

afterAll(() => servers.forEach((server) => server.close()));
beforeEach(() => servers.forEach((server) => server.reset()));

const STILL_THERE = "Your mail server refused to move that. It is still in its old folder.";
const removals = [
  ["a move", (s: typeof plain) => moveMessages(s.session(), "INBOX", ["7"], "Trash")],
  ["a move that reports the new uid", (s: typeof plain) => moveWithUids(s.session(), "INBOX", ["7"], "Trash")],
  ["a delete that goes to the trash", (s: typeof plain) => deleteMessages(s.session(), "INBOX", ["7"], "Trash")],
] as const;

describe("a server without the MOVE command", () => {
  for (const [name, run] of removals) {
    test(`${name} never erases the mail when the copy is refused`, async () => {
      plain.refuse.add("UID COPY");
      await expect(run(plain)).rejects.toThrow(STILL_THERE);
      expect(plain.changes()).toEqual(["UID COPY 7 Trash"]);
    });

    test(`${name} copies first, then erases`, async () => {
      await run(plain);
      expect(plain.changes()).toEqual(["UID COPY 7 Trash", "UID STORE 7 +FLAGS.SILENT (\\Deleted)", "UID EXPUNGE 7"]);
    });
  }

  test("an original that can't be removed after the copy is an error, and it stays", async () => {
    plain.refuse.add("UID STORE");
    await expect(moveMessages(plain.session(), "INBOX", ["7"], "Trash")).rejects.toThrow(STILL_THERE);
    expect(plain.changes().some((line) => line.includes("EXPUNGE"))).toBe(false);
  });

  test("the new uid comes back, so a rule's move can be undone", async () => {
    expect(await moveWithUids(plain.session(), "INBOX", ["7"], "Trash")).toEqual(new Map([["7", "42"]]));
  });
});

describe("a server with the MOVE command", () => {
  for (const [name, run] of removals) {
    test(`${name} says so when it is refused`, async () => {
      mover.refuse.add("UID MOVE");
      await expect(run(mover)).rejects.toThrow(STILL_THERE);
      expect(mover.changes()).toEqual(["UID MOVE 7 Trash"]);
    });
  }

  test("a refused not-junk mark never stops the move out of Junk", async () => {
    mover.refuse.add("UID STORE");
    await moveMessages(mover.session(), "Junk", ["7"], "INBOX", { notJunk: true });
    expect(mover.changes().at(-1)).toBe("UID MOVE 7 INBOX");
  });
});

describe("deleting for good and marking", () => {
  for (const step of ["UID STORE", "UID EXPUNGE"]) {
    test(`a refused ${step} is an error`, async () => {
      plain.refuse.add(step);
      await expect(deleteMessages(plain.session(), "Trash", ["7"], "Trash")).rejects.toThrow("refused to delete that");
    });
  }

  test("a refused star or read mark is an error, when it is set and when it is taken off", async () => {
    plain.refuse.add("UID STORE");
    await expect(setFlags(plain.session(), "INBOX", ["7"], { add: ["\\Flagged"] })).rejects.toThrow("refused that change");
    await expect(setFlags(plain.session(), "INBOX", ["7"], { remove: ["\\Seen"] })).rejects.toThrow("refused that change");
  });

  test("a star the folder can't keep is an error too, not a star that vanishes later", async () => {
    await expect(setFlags(strict.session(), "INBOX", ["7"], { add: ["\\Flagged"] })).rejects.toThrow("refused that change");
    expect(strict.changes()).toEqual([]);
    await setFlags(strict.session(), "INBOX", ["7"], { add: ["\\Seen"] });
    expect(strict.changes()).toEqual(["UID STORE 7 +FLAGS (\\Seen)"]);
  });
});

describe("a connection that drops in the middle", () => {
  const forGood = (s: typeof plain) => deleteMessages(s.session(), "Trash", ["7"], "Trash");
  const star = (s: typeof plain) => setFlags(s.session(), "INBOX", ["7"], { add: ["\\Flagged"] });
  const unread = (s: typeof plain) => setFlags(s.session(), "INBOX", ["7"], { remove: ["\\Seen"] });
  const drops = [
    ...removals.flatMap(([name, run]) => [
      [name, mover, "UID MOVE", run, "Check both folders."] as const,
      [name, plain, "UID COPY", run, "Check both folders."] as const,
      [`${name}, after a good copy`, plain, "UID EXPUNGE", run, "Check both folders."] as const,
    ]),
    ["a delete for good", plain, "UID STORE", forGood, "may or may not be deleted"] as const,
    ["a delete for good", plain, "UID EXPUNGE", forGood, "may or may not be deleted"] as const,
    ["a star", plain, "UID STORE", star, "may not be saved"] as const,
    ["an unread mark", plain, "UID STORE", unread, "may not be saved"] as const,
  ];
  for (const [name, server, command, run, says] of drops) {
    for (const ending of ["hangUp", "slam", "bye"] as const) {
      test(`${name}: ${ending} on ${command} is never called a refusal`, async () => {
        server[ending].add(command);
        const failure = await run(server).then(() => null, (err: Error) => err);
        expect(failure).toBeInstanceOf(MailInterruptedError);
        expect(failure!.message).toStartWith("The connection to your mail server dropped");
        expect(failure!.message).toContain(says);
        expect(failure!.message).not.toMatch(/refused|still in|still there/);
        expect(server.line(command)).toBeDefined();
      });
    }
  }

  test("the numbers on the Overview are counted again, since the mail may have moved", async () => {
    const session = signIn(mover.session());
    const target = { folder: "INBOX", uids: ["7"] };
    const attempts = [
      () => moveMessagesAction(sessionKey(session), { ...target, destination: "Trash" }),
      () => deleteMessagesAction(sessionKey(session), target),
      () => setFlagsAction(sessionKey(session), { ...target, seen: true }),
    ];
    for (const name of ["UID MOVE", "UID STORE"]) mover.hangUp.add(name);
    for (const attempt of attempts) {
      await getSnapshot(session, { days: 7 });
      mover.lines.length = 0;
      await getSnapshot(session, { days: 7 });
      expect(mover.lines).toEqual([]);
      expect(await attempt()).toMatchObject({ ok: false });
      mover.lines.length = 0;
      await getSnapshot(session, { days: 7 });
      expect(mover.lines).not.toEqual([]);
    }
  });
});

test("the screen is told, so it can put the mail back in the list", async () => {
  for (const name of ["UID COPY", "UID STORE"]) plain.refuse.add(name);
  const account = sessionKey(signIn(plain.session()));
  const target = { folder: "INBOX", uids: ["7"] };
  expect(await moveMessagesAction(account, { ...target, destination: "Trash" })).toEqual({ ok: false, error: STILL_THERE });
  expect(await deleteMessagesAction(account, target)).toEqual({ ok: false, error: STILL_THERE });
  expect(await setFlagsAction(account, { ...target, seen: true })).toEqual({ ok: false, error: "Your mail server refused that change." });
});
