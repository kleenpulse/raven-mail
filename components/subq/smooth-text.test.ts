import { describe, expect, test } from "bun:test";
import { charCount, nextReveal } from "@/components/subq/smooth-text";

describe("nextReveal", () => {
  test("types at a steady pace when the stream is just ahead", () => {
    expect(nextReveal(0, 10, 0.1)).toBeCloseTo(7);
  });

  test("speeds up to catch a burst, so a long backlog clears in about a second", () => {
    let at = 0;
    for (let i = 0; i < 60; i++) at = nextReveal(at, 1_000, 1 / 60);
    expect(at).toBeGreaterThan(900);
  });

  test("never passes the text it has", () => {
    expect(nextReveal(9.5, 10, 1)).toBe(10);
    expect(nextReveal(12, 10, 0.1)).toBe(10);
  });
});

test("charCount counts emoji as one character", () => {
  expect(charCount("hi 👋")).toBe(4);
});
