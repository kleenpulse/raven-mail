import { beforeEach, describe, expect, test } from "bun:test";
import { createSendQueue, pickOrphan, SendCancelled, SendUnsure } from "@/lib/mail/pending-send";

const DELAY = 30;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let sent: string[];
let log: string[];
let failNext: boolean;
let delay: number;

function makeQueue(send?: (p: string, id: string) => Promise<void>, leaving?: () => boolean) {
  let n = 0;
  return createSendQueue<string>({
    delayMs: () => delay,
    newId: () => `s${++n}`,
    forgetUnsureAfterMs: DELAY,
    leaving,
    send:
      send ??
      (async (p) => {
        if (failNext) {
          failNext = false;
          throw new Error("NO");
        }
        sent.push(p);
      }),
    persist: {
      save: (id) => log.push(`save ${id}`),
      sending: (id) => log.push(`sending ${id}`),
      remove: (id) => log.push(`remove ${id}`),
    },
    cancel: (p, id) => log.push(`cancel ${p} ${id}`),
    onSent: (p) => log.push(`sent ${p}`),
    onCancelled: (p) => log.push(`cancelled ${p}`),
    onFailed: (p) => log.push(`failed ${p}`),
  });
}

beforeEach(() => {
  sent = [];
  log = [];
  failNext = false;
  delay = DELAY;
});

describe("createSendQueue", () => {
  test("waits out the window, then sends once", async () => {
    const q = makeQueue();
    const { id, until } = q.defer("hello");
    expect(until).toBeGreaterThan(Date.now());
    expect(q.isWaiting(id)).toBe(true);
    expect(q.anyWaiting()).toBe(true);
    expect(q.pending()).toBe(1);
    await sleep(DELAY / 2);
    expect(sent).toEqual([]);
    await sleep(DELAY + 10);
    expect(sent).toEqual(["hello"]);
    expect(q.anyWaiting()).toBe(false);
    expect(q.pending()).toBe(0);
    expect(log).toEqual(["save s1", "sending s1", "remove s1", "sent hello"]);
  });

  test("undo inside the window gives the payload back and never sends", async () => {
    const q = makeQueue();
    const { id } = q.defer("hello");
    expect(q.undo(id)).toBe("hello");
    expect(q.pending()).toBe(0);
    await sleep(DELAY + 10);
    expect(sent).toEqual([]);
    expect(log).toEqual(["save s1", "remove s1"]);
    expect(q.undo(id)).toBeNull();
  });

  test("undo is too late once the send has started", async () => {
    let release!: () => void;
    const q = makeQueue(() => new Promise<void>((r) => (release = r)));
    const { id } = q.defer("hello");
    await sleep(DELAY + 10);
    expect(q.isWaiting(id)).toBe(false);
    expect(q.undo(id)).toBeNull();
    expect(q.pending()).toBe(1);
    release();
    await sleep(0);
    expect(q.pending()).toBe(0);
  });

  test("Off (0 s) sends at once, with no timer", async () => {
    delay = 0;
    const q = makeQueue();
    q.defer("now");
    await sleep(0);
    expect(sent).toEqual(["now"]);
  });

  test("flush sends everything still waiting, now", async () => {
    const q = makeQueue();
    q.defer("a");
    q.defer("b");
    await q.flush();
    expect(sent).toEqual(["a", "b"]);
    await sleep(DELAY + 10);
    expect(sent).toEqual(["a", "b"]);
  });

  test("a failed send is reported and its record removed", async () => {
    const q = makeQueue();
    failNext = true;
    q.defer("oops");
    await q.flush();
    expect(sent).toEqual([]);
    expect(log).toEqual(["save s1", "sending s1", "remove s1", "failed oops"]);
    expect(q.pending()).toBe(0);
  });
});

describe("createSendQueue: no answer", () => {
  test("the record outlives the report, so a page that is going away leaves it behind", async () => {
    const q = makeQueue(() => Promise.reject(new SendUnsure()));
    q.defer("hello");
    await q.flush();
    expect(log).toEqual(["save s1", "sending s1", "failed hello"]);
    expect(q.pending()).toBe(0);
    await sleep(DELAY + 20);
    expect(log).toEqual(["save s1", "sending s1", "failed hello", "remove s1"]);
  });
});

describe("createSendQueue: no answer, while the user leaves", () => {
  test("the record stays as long as the page is on its way out, and goes when it stays after all", async () => {
    let leaving = true;
    const q = makeQueue(
      () => Promise.reject(new SendUnsure()),
      () => leaving,
    );
    q.defer("hello");
    await q.flush();
    await sleep(DELAY * 4);
    expect(log).not.toContain("remove s1");
    leaving = false;
    await sleep(DELAY * 2);
    expect(log.filter((line) => line === "remove s1")).toHaveLength(1);
  });
});

describe("createSendQueue: cancel while sending", () => {
  test("the send is handed its id, so the far side can be told which one to stop", async () => {
    const seen: string[] = [];
    const q = makeQueue(async (_p, id) => void seen.push(id));
    const { id } = q.defer("hello");
    await q.flush();
    expect(seen).toEqual([id]);
  });

  test("cancel asks once, and a send that stops is reported as cancelled, not failed", async () => {
    let stop!: (err: Error) => void;
    const q = makeQueue(() => new Promise<void>((_r, reject) => (stop = reject)));
    const { id } = q.defer("hello");
    const flushed = q.flush();
    expect(q.cancel(id)).toBe(true);
    expect(q.cancel(id)).toBe(false);
    expect(q.pending()).toBe(1);
    stop(new SendCancelled());
    await flushed;
    expect(q.pending()).toBe(0);
    expect(log).toEqual(["save s1", "sending s1", "cancel hello s1", "remove s1", "cancelled hello"]);
  });

  test("a cancel that comes too late changes nothing: the send is reported as sent", async () => {
    let release!: () => void;
    const q = makeQueue(() => new Promise<void>((r) => (release = r)));
    const { id } = q.defer("hello");
    const flushed = q.flush();
    expect(q.cancel(id)).toBe(true);
    release();
    await flushed;
    expect(log).toEqual(["save s1", "sending s1", "cancel hello s1", "remove s1", "sent hello"]);
    expect(q.cancel(id)).toBe(false);
  });

  test("there is nothing to cancel while a send still waits, or once it is over", async () => {
    const q = makeQueue();
    const { id } = q.defer("hello");
    expect(q.cancel(id)).toBe(false);
    await q.flush();
    expect(q.cancel(id)).toBe(false);
    expect(q.cancel("nope")).toBe(false);
    expect(log).not.toContain("cancel hello s1");
  });
});

describe("pickOrphan", () => {
  const rec = (id: string, until: number, sending?: boolean) => ({ id, until, sending });

  test("a record another live tab still holds is left alone", () => {
    const records = [rec("a", 100)];
    expect(pickOrphan(records, () => true)).toEqual({ restore: null, keep: records });
  });

  test("brings back the newest orphan and keeps the rest for later", () => {
    const live = rec("live", 300);
    const older = rec("old", 100);
    const newer = rec("new", 200, true);
    const { restore, keep } = pickOrphan([older, live, newer], (id) => id === "live");
    expect(restore).toBe(newer);
    expect(keep).toEqual([older, live]);
  });

  test("nothing stored, nothing to do", () => {
    expect(pickOrphan([], () => false)).toEqual({ restore: null, keep: [] });
  });
});
