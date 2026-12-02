import { describe, expect, test } from "bun:test";
import { answeredBy, askName } from "@/components/jev/ask-name";
import type { AskTurn } from "@/components/jev/ask-store";
import type { JevStatus, KeyStatus } from "@/lib/jev/client";

const NO_KEY: KeyStatus = { source: null, hint: null, live: false };
const status = (jev: Partial<KeyStatus>, kage: boolean, subq: Partial<KeyStatus> = {}): JevStatus => ({
  ...NO_KEY,
  ...jev,
  kage,
  subq: { ...NO_KEY, ...subq },
  savant: false,
});

describe("askName", () => {
  test("a live user key or server key keeps the Jev name", () => {
    expect(askName(status({ source: "user", hint: "abcd", live: true }, true))).toBe("Jev");
    expect(askName(status({ source: "server", live: true }, true))).toBe("Jev");
  });

  test("a key TypeSafe rejected reads Ask Kage", () => {
    expect(askName(status({ source: "server", live: false }, true))).toBe("Kage");
    expect(askName(status({ source: "user", hint: "abcd", live: false }, true))).toBe("Kage");
  });

  test("no key with Kage on reads Ask Kage", () => {
    expect(askName(status({}, true))).toBe("Kage");
  });

  test("with Kage off it stays Jev, on its keyword rules", () => {
    expect(askName(status({}, false))).toBe("Jev");
    expect(askName(status({ source: "server", live: false }, false))).toBe("Jev");
  });

  test("a live SubQ key answers when Jev has no working key", () => {
    expect(askName(status({}, true, { source: "server", live: true }))).toBe("SubQ");
    expect(askName(status({ source: "server", live: false }, true, { source: "server", live: true }))).toBe("SubQ");
  });

  test("Jev wins over SubQ at the same level, but the user's own SubQ key wins over the server's Jev", () => {
    expect(askName(status({ source: "server", live: true }, true, { source: "server", live: true }))).toBe("Jev");
    expect(askName(status({ source: "server", live: true }, true, { source: "user", hint: "wxyz", live: true }))).toBe("SubQ");
  });
});

const turn = (source?: string): AskTurn =>
  ({ id: source ?? "x", question: "q", status: "done", stages: [], at: 0, answer: source ? { plan: { source } } : undefined }) as AskTurn;

describe("answeredBy", () => {
  test("no answers yet names nobody, so the key's guess stands", () => {
    expect(answeredBy([])).toBeNull();
    expect(answeredBy([turn()])).toBeNull();
  });

  test("a dead key that fell back to Kage reads Kage", () => {
    expect(answeredBy([turn("kage")])).toBe("Kage");
  });

  test("the latest engine answer wins; keyword and suggested answers are skipped", () => {
    expect(answeredBy([turn("kage"), turn("jev")])).toBe("Jev");
    expect(answeredBy([turn("jev"), turn("kage"), turn("heuristic"), turn("forced")])).toBe("Kage");
  });
});

describe("answeredBy with SubQ", () => {
  test("a SubQ answer names SubQ", () => {
    expect(answeredBy([turn("kage"), turn("subq")])).toBe("SubQ");
  });
});
