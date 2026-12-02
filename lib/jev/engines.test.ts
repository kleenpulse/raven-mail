import { describe, expect, test } from "bun:test";
import { inEngineOrder, providerEngine, type KeySource, type Provider } from "@/lib/jev/engines";

const order = (keys: Partial<Record<`${KeySource}:${Provider}`, string>>) =>
  inEngineOrder((source, provider) => keys[`${source}:${provider}`]).map(({ source, provider }) => `${source}:${provider}`);

describe("inEngineOrder", () => {
  test("the user's keys come before the server's, Jev before SubQ within each", () => {
    expect(order({ "server:typesafe": "a", "server:subq": "b", "user:subq": "c", "user:typesafe": "d" })).toEqual([
      "user:typesafe",
      "user:subq",
      "server:typesafe",
      "server:subq",
    ]);
  });

  test("the user's SubQ key outranks the server's Jev key", () => {
    expect(order({ "server:typesafe": "a", "user:subq": "c" })[0]).toBe("user:subq");
  });

  test("missing keys are skipped", () => {
    expect(order({})).toEqual([]);
  });

  test("providers name their engines", () => {
    expect([providerEngine("typesafe"), providerEngine("subq")]).toEqual(["jev", "subq"]);
  });
});
