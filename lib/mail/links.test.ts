import { describe, expect, test } from "bun:test";
import { decodeHtmlEntities, extractMailLinks, filterMailLinks } from "@/lib/mail/links";

describe("decodeHtmlEntities", () => {
	test("decodes named, decimal and hex entities in a single pass", () => {
		expect(decodeHtmlEntities("a &amp; b &lt; c &#38; &#x26;")).toBe("a & b < c & &");
		expect(decodeHtmlEntities("&amp;lt;")).toBe("&lt;");
		expect(decodeHtmlEntities("Sign&nbsp;in &mdash; Claude&rsquo;s link")).toBe("Sign in \u2014 Claude\u2019s link");
	});
});

describe("extractMailLinks", () => {
	test("extracts anchor links with labels and decoded query parameters", () => {
		const html = `
			<div>
				<h1>Sign in to Claude</h1>
				<a href="https://claude.ai/magic-link?token=abc&amp;email=user%40example.com" target="_blank">
					<span>Sign in</span>
				</a>
				<p>Need a hand? Contact <a href="https://support.anthropic.com/">Anthropic Support</a>.</p>
			</div>
		`;
		expect(extractMailLinks({ html })).toEqual([
			{
				url: "https://claude.ai/magic-link?token=abc&email=user%40example.com",
				label: "Sign in",
				host: "claude.ai",
				path: "/magic-link?token=abc&email=user%40example.com",
				insecure: false,
			},
			{
				url: "https://support.anthropic.com/",
				label: "Anthropic Support",
				host: "support.anthropic.com",
				path: "",
				insecure: false,
			},
		]);
	});

	test("falls back to aria-label, title and inner image alt when anchor has no text", () => {
		const html = `
			<a href="https://example.com/a" aria-label="Open workspace"><svg></svg></a>
			<a href="https://example.com/b" title="Read docs"><span></span></a>
			<a href="https://example.com/c"><img src="https://cdn.example.com/logo.png" alt="Anthropic Home"></a>
		`;
		expect(extractMailLinks({ html }).map((l) => [l.label, l.path])).toEqual([
			["Open workspace", "/a"],
			["Read docs", "/b"],
			["Anthropic Home", "/c"],
		]);
	});

	test("preserves inline tag spacing without splitting words while separating blocks", () => {
		const html = `
			<a href="https://example.com/inline"><strong>Ver</strong>ify email</a>
			<a href="https://example.com/block"><div>Sign</div><div>in</div></a>
		`;
		expect(extractMailLinks({ html }).map((l) => l.label)).toEqual(["Verify email", "Sign in"]);
	});

	test("drops redundant labels that duplicate the url or host", () => {
		const html = `
			<a href="https://www.github.com/org/repo">https://www.github.com/org/repo</a>
			<a href="https://docs.example.com/">docs.example.com</a>
			<a href="https://www.anthropic.com">www.anthropic.com</a>
		`;
		expect(extractMailLinks({ html })).toEqual([
			{ url: "https://www.github.com/org/repo", label: null, host: "github.com", path: "/org/repo", insecure: false },
			{ url: "https://docs.example.com/", label: null, host: "docs.example.com", path: "", insecure: false },
			{ url: "https://www.anthropic.com/", label: null, host: "anthropic.com", path: "", insecure: false },
		]);
	});

	test("deduplicates urls keeping first position and upgrading a missing label", () => {
		const html = `
			<a href="https://claude.ai/magic?t=1"><img src="https://claude.ai/hero.png" alt=""></a>
			<a href="https://support.anthropic.com">Support</a>
			<a href="https://claude.ai/magic?t=1">Sign in</a>
			<p>Or paste https://claude.ai/magic?t=1 into your browser.</p>
		`;
		expect(extractMailLinks({ html }).map((l) => ({ label: l.label, url: l.url }))).toEqual([
			{ label: "Sign in", url: "https://claude.ai/magic?t=1" },
			{ label: "Support", url: "https://support.anthropic.com/" },
		]);
	});

	test("ignores non-web schemes, relative links, comments, style blocks and image srcs", () => {
		const html = `
			<style>body { background: url(https://cdn.example.com/bg.png); }</style>
			<!-- <a href="https://hidden.example.com/mso">MSO only</a> -->
			<img src="https://tracker.example.com/pixel.gif" alt="pixel">
			<a href="mailto:help@example.com">Email us</a>
			<a href="tel:+15551234567">Call</a>
			<a href="cid:logo@example">Inline</a>
			<a href="#top">Back to top</a>
			<a href="/relative/path">Relative</a>
			<a href="javascript:alert(1)">Nope</a>
			<a href="http://localhost:3000/callback?ok=1">Local callback</a>
		`;
		expect(extractMailLinks({ html })).toEqual([
			{
				url: "http://localhost:3000/callback?ok=1",
				label: "Local callback",
				host: "localhost:3000",
				path: "/callback?ok=1",
				insecure: true,
			},
		]);
	});

	test("extracts bare urls from plain text messages and trims trailing punctuation", () => {
		const text = [
			"Preview is live at https://raven-web-123.preview.example.",
			"See (https://en.wikipedia.org/wiki/Email_(client)) and <https://example.com/a?x=1&y=2>, thanks!",
		].join("\n");
		expect(extractMailLinks({ text }).map((l) => l.url)).toEqual([
			"https://raven-web-123.preview.example/",
			"https://en.wikipedia.org/wiki/Email_(client)",
			"https://example.com/a?x=1&y=2",
		]);
	});

	test("extracts bare urls in html paragraphs outside anchors", () => {
		const html = `<p>Copy this URL: https://claude.ai/login?code=99&amp;next=/chats.</p>`;
		expect(extractMailLinks({ html })).toEqual([
			{
				url: "https://claude.ai/login?code=99&next=/chats",
				label: null,
				host: "claude.ai",
				path: "/login?code=99&next=/chats",
				insecure: false,
			},
		]);
	});

	test("lists anchors and bare urls in the order they appear in the message", () => {
		const html = `
			<p>Docs first: https://docs.example.com/start</p>
			<a href="https://example.com/a">First button</a>
			<p>Then https://shop.example.com/sale, and</p>
			<a href="https://example.com/b">Second button</a>
			<p>Last one: https://example.com/tail.</p>
		`;
		expect(extractMailLinks({ html }).map((l) => l.url)).toEqual([
			"https://docs.example.com/start",
			"https://example.com/a",
			"https://shop.example.com/sale",
			"https://example.com/b",
			"https://example.com/tail",
		]);
	});

	test("keeps a bare url's earlier position when a later anchor names it", () => {
		const html = `
			<p>Paste https://claude.ai/magic?t=1 into your browser, or</p>
			<a href="https://support.anthropic.com">Support</a>
			<a href="https://claude.ai/magic?t=1">Sign in</a>
		`;
		expect(extractMailLinks({ html }).map((l) => ({ label: l.label, url: l.url }))).toEqual([
			{ label: "Sign in", url: "https://claude.ai/magic?t=1" },
			{ label: "Support", url: "https://support.anthropic.com/" },
		]);
	});

	test("strips zero-width characters and truncates overly long labels", () => {
		const longText = "Click here ".repeat(20);
		const html = `<a href="https://example.com/long">\u200B${longText}\uFEFF</a>`;
		const [link] = extractMailLinks({ html });
		expect(link?.label?.length).toBeLessThanOrEqual(120);
		expect(link?.label?.endsWith("\u2026")).toBe(true);
	});

	test("caps extracted links at 200 unique entries", () => {
		const html = Array.from({ length: 240 }, (_, i) => `<a href="https://example.com/${i}">Link ${i}</a>`).join("");
		expect(extractMailLinks({ html })).toHaveLength(200);
	});
});

describe("filterMailLinks", () => {
	const links = extractMailLinks({
		html: `
			<a href="https://claude.ai/magic-link?token=1">Sign in</a>
			<a href="https://support.anthropic.com/docs">Anthropic Support</a>
			<a href="https://github.com/kleenpulse/raven-mail">GitHub</a>
		`,
	});

	test("matches multi-word queries across label and url", () => {
		expect(filterMailLinks(links, "claude sign").map((l) => l.label)).toEqual(["Sign in"]);
		expect(filterMailLinks(links, "anthropic docs").map((l) => l.label)).toEqual(["Anthropic Support"]);
		expect(filterMailLinks(links, "   ")).toHaveLength(3);
		expect(filterMailLinks(links, "missing")).toEqual([]);
	});
});
