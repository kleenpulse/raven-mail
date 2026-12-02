import { describe, expect, test } from "bun:test";
import { savantBlocks } from "@/hooks/use-savant";

describe("savantBlocks", () => {
  test("splits a summary into a paragraph, a label and a list", () => {
    const text = "Dana needs the deck by Thursday.\nThe offsite moved.\n\nTo do:\n- Send the deck (Thursday)\n* Book flights by Dec 10";
    expect(savantBlocks(text)).toEqual([
      { kind: "text", text: "Dana needs the deck by Thursday. The offsite moved." },
      { kind: "label", text: "To do" },
      { kind: "list", items: ["Send the deck (Thursday)", "Book flights by Dec 10"] },
    ]);
  });

  test("a blank line starts a new paragraph", () => {
    expect(savantBlocks("One.\n\nTwo.")).toEqual([
      { kind: "text", text: "One." },
      { kind: "text", text: "Two." },
    ]);
  });

  test("a sentence ending in a colon is not mistaken for a label", () => {
    expect(savantBlocks("She asked three things, and here they are: ")[0]).toMatchObject({ kind: "text" });
  });
});
