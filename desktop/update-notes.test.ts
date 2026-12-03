import { describe, expect, test } from "bun:test";
import { updateNotes } from "./update-notes";

const V0_19_0 = `<h3>Added</h3>
<ul>
<li><strong>SubQ</strong> is now a second engine next to Jev. SubQ Snap can answer<br>
Ask, Deep triage and your rules. Your own keys come first, then this<br>
Raven&#39;s keys, and Jev comes before SubQ each time.</li>
<li>Writing help, if you save your own SubQ key. SubQ Savant writes it<br>
while you watch.
<ul>
<li><strong>Summarize</strong> in the email reader tells you what the conversation<br>
is about.</li>
<li><strong>Draft</strong> in a reply writes the reply.</li>
</ul>
</li>
<li>Writing help only ever uses your own key, never the server&#39;s.</li>
</ul>
<h3>Fixed</h3>
<ul>
<li>Scrolling inside a card, like the daily brief&#39;s note, no longer hides<br>
the Ask button. Only scrolling the page itself does.</li>
</ul>
<hr>
<p>Download the installer for your system below. SHA256SUMS.txt has the checksum of every file.</p>`;

describe("updateNotes", () => {
	test("reads the first sentence of each top-level change and counts the fixes", () => {
		expect(updateNotes(V0_19_0)).toEqual({
			headlines: ["SubQ is now a second engine next to Jev.", "Writing help, if you save your own SubQ key.", "Writing help only ever uses your own key, never the server's."],
			more: 0,
			fixes: 1,
		});
	});

	test("keeps three headlines and counts the rest", () => {
		const items = ["One.", "Two.", "Three.", "Four.", "Five."].map((t) => `<li>${t}</li>`).join("");
		expect(updateNotes(`<h3>Added</h3><ul>${items}</ul><h3>Fixed</h3><ul><li>A.</li><li>B.</li></ul>`)).toEqual({
			headlines: ["One.", "Two.", "Three."],
			more: 2,
			fixes: 2,
		});
	});

	test("only fixes", () => {
		expect(updateNotes("<h3>Fixed</h3><ul><li>Back returns to the list.</li></ul>")).toEqual({ headlines: [], more: 0, fixes: 1 });
	});

	test("shortens a long sentence at a word", () => {
		const long = `A ${"very ".repeat(30)}long change.`;
		const [line] = updateNotes(`<ul><li>${long}</li></ul>`)!.headlines;
		expect(line.length).toBeLessThanOrEqual(90);
		expect(line.endsWith("very…")).toBe(true);
	});

	test("decodes entities and drops tags", () => {
		expect(updateNotes("<ul><li>Settings &rarr; <code>Account</code> &amp; more &#x2014; done</li></ul>")!.headlines).toEqual(["Settings &rarr; Account & more — done"]);
	});

	test("nothing usable gives nothing", () => {
		expect(updateNotes("")).toBeUndefined();
		expect(updateNotes("<p>No list here.</p>")).toBeUndefined();
		expect(updateNotes(null)).toBeUndefined();
		expect(updateNotes(42)).toBeUndefined();
		expect(updateNotes([{ version: "1.0.0", note: "<ul><li>From a list.</li></ul>" }])).toEqual({ headlines: ["From a list."], more: 0, fixes: 0 });
		expect(updateNotes([{ version: "1.0.0", note: null }])).toBeUndefined();
	});
});
