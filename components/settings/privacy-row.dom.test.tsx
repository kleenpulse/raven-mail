import "@/test/dom";
import { afterEach, expect, test } from "bun:test";

const { render, cleanup } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { SectionBody } = await import("./sections");

const account = { key: "k", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;

afterEach(cleanup);

test("About links to the privacy page of this server", () => {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<AccountProvider account={account}>
				<SectionBody section="about" />
			</AccountProvider>
		</QueryClientProvider>,
	);
	const row = document.getElementById("setting-privacy")!;
	expect(row.textContent).toContain("What Raven does with your password and your mail");
	expect(row.querySelector("a")!.getAttribute("href")).toBe("/privacy");
});
