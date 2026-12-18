import { jsonResponse } from "@/test/dom";
import { afterEach, describe, expect, test } from "bun:test";
import type { LifeCard, LifeResponse } from "@/lib/life/types";

const React = await import("react");
const { render, screen, cleanup, waitFor, act, fireEvent, within } = await import("@testing-library/react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AccountProvider } = await import("@/components/providers/account-provider");
const { LifeCards } = await import("./life-cards");
const { hideLifeCard, showAllLifeCards } = await import("@/lib/life/hidden");
const { resetPrefs, setPref } = await import("@/lib/prefs/store");

const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const realFetch = globalThis.fetch;
const urls: string[] = [];

const mail = (uid: string, name: string, address: string) => ({
	folder: "INBOX",
	uid,
	messageId: `<m${uid}@x.example>`,
	subject: `Subject ${uid}`,
	from: { name, address },
	date: new Date(Date.now() - 3_600_000).toISOString(),
});

const parcel = (): LifeCard => ({
	id: "INBOX:1:0",
	kind: "package",
	basis: "markup",
	status: "shipped",
	tracking: "SL4482019375GB",
	carrier: "FedEx",
	item: "Aria wireless headphones",
	arrives: { date: day(2) },
	mail: mail("1", "DHL Express", "noreply@random-domain.example"),
});
const flight = (): Extract<LifeCard, { kind: "flight" }> => ({
	id: "INBOX:2:0",
	kind: "flight",
	basis: "markup",
	flight: "NW 417",
	from: "LHR",
	to: "JFK",
	departs: { date: day(6), time: "10:25", offsetMin: 0 },
	confirmation: "K7RQ2M",
	mail: mail("2", "Northwind Air", "bookings@northwindair.example"),
});
const bill = (): Extract<LifeCard, { kind: "bill" }> => ({
	id: "INBOX:3:0",
	kind: "bill",
	basis: "text",
	due: { date: day(9) },
	amount: { value: "82.10", currency: "£" },
	mail: mail("3", "billing@brightgrid.example", "billing@brightgrid.example"),
});
const extra = (n: number): LifeCard => ({
	id: `INBOX:${10 + n}:0`,
	kind: "package",
	basis: "text",
	status: "shipped",
	tracking: `EXTRA000000${n}`,
	mail: mail(String(10 + n), "Shop", "shipping@shop.example"),
});

let reply: LifeResponse = { cards: [], read: 0, skipped: 0 };
let status = 200;

function stubServer(cards: LifeCard[]) {
	reply = { cards, read: cards.length, skipped: 0 };
	globalThis.fetch = (async (url: string) => {
		urls.push(url);
		return status === 200 ? jsonResponse({ ok: true, data: reply }) : jsonResponse({ ok: false, error: "Mail server error.", code: "mail_server" }, status);
	}) as typeof fetch;
}

afterEach(() => {
	cleanup();
	urls.length = 0;
	status = 200;
	showAllLifeCards();
	resetPrefs();
	globalThis.fetch = realFetch;
});

const account = { key: "k", email: "me@home.example", displayName: "Me", provider: "custom", jev: { source: null, hint: null } } as never;

async function scene(run: (client: InstanceType<typeof QueryClient>) => Promise<void>) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<AccountProvider account={account}>
				<LifeCards />
			</AccountProvider>
		</QueryClientProvider>,
	);
	try {
		await run(client);
	} finally {
		cleanup();
		client.clear();
	}
}

const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-life-card]")];
const settled = (client: InstanceType<typeof QueryClient>) => waitFor(() => expect(urls.length > 0 && client.isFetching() === 0).toBe(true));

describe("LifeCards", () => {
	test("shows one card for each thing, with what the mail says", async () => {
		stubServer([parcel(), flight(), bill()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(3));
			expect(screen.getByRole("heading", { name: "Packages, flights and bills" })).toBeTruthy();
			expect(urls).toHaveLength(1);
			expect(urls[0]).toMatch(/^\/api\/life\?tz=/);
			const [first, second, third] = tiles();
			expect(first!.getAttribute("aria-label")).toBe("On the way: Aria wireless headphones");
			expect(within(first!).getByText("FedEx, tracking SL4482019375GB")).toBeTruthy();
			expect(second!.getAttribute("aria-label")).toBe("Flight: NW 417, LHR to JFK");
			expect(within(second!).getByText("Time as the mail gives it, UTC")).toBeTruthy();
			expect(within(second!).getByText("Confirmation K7RQ2M")).toBeTruthy();
			expect(third!.getAttribute("aria-label")).toBe("Mail says a bill is due: £82.10");
			expect(within(third!).getByText(/^Due .*, in 9 days$/)).toBeTruthy();
		});
	});

	test("every card shows the address the mail really came from, whatever brand the markup names", async () => {
		stubServer([parcel(), bill()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(2));
			const [first, second] = tiles();
			expect(within(first!).getByText("noreply@random-domain.example")).toBeTruthy();
			expect(first!.textContent).toContain("From DHL Express, noreply@random-domain.example");
			expect(second!.textContent).toContain("From billing@brightgrid.example");
			expect(second!.textContent).not.toContain("billing@brightgrid.example, billing@brightgrid.example");
		});
	});

	test("the only link on a card opens the mail inside Raven", async () => {
		stubServer([parcel(), flight(), bill()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(3));
			const links = [...document.querySelectorAll("#life-cards a")].map((a) => a.getAttribute("href"));
			expect(links).toEqual([
				"/mail?folder=INBOX&uid=1&mid=%3Cm1%40x.example%3E",
				"/mail?folder=INBOX&uid=2&mid=%3Cm2%40x.example%3E",
				"/mail?folder=INBOX&uid=3&mid=%3Cm3%40x.example%3E",
			]);
			expect(document.querySelectorAll("#life-cards img, #life-cards iframe")).toHaveLength(0);
		});
	});

	test("says where each card's facts come from", async () => {
		stubServer([parcel(), bill()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(2));
			const [first, second] = tiles();
			expect(within(first!).getByText("Mail data")).toBeTruthy();
			expect(within(second!).getByText("Mail text")).toBeTruthy();
			expect(screen.getByText(/Raven does not check it with the carrier, airline or biller/)).toBeTruthy();
		});
	});

	test("a copy button is there only when there is a code to copy", async () => {
		stubServer([parcel(), flight(), bill()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(3));
			const [first, second, third] = tiles();
			expect(within(first!).getByRole("button", { name: "Copy tracking number" })).toBeTruthy();
			expect(within(second!).getByRole("button", { name: "Copy confirmation code" })).toBeTruthy();
			expect(within(third!).queryByRole("button", { name: /copy/i })).toBeNull();
		});
	});

	test("shows three cards, and the rest on request", async () => {
		stubServer([parcel(), flight(), bill(), extra(1), extra(2)]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(3));
			const more = screen.getByRole("button", { name: "Show 2 more" });
			expect(more.getAttribute("aria-expanded")).toBe("false");
			await act(async () => fireEvent.click(more));
			expect(tiles()).toHaveLength(5);
			const fewer = screen.getByRole("button", { name: "Show fewer" });
			expect(fewer.getAttribute("aria-expanded")).toBe("true");
			await act(async () => fireEvent.click(fewer));
			expect(tiles()).toHaveLength(3);
		});
	});

	test("on a narrow screen it shows one card, and the rest on request", async () => {
		const wide = window.matchMedia;
		window.matchMedia = ((query: string) => ({
			matches: query === "(max-width: 639px)",
			media: query,
			addEventListener() {},
			removeEventListener() {},
		})) as unknown as typeof window.matchMedia;
		stubServer([parcel(), flight(), bill()]);
		try {
			await scene(async () => {
				await waitFor(() => expect(tiles()).toHaveLength(1));
				await act(async () => fireEvent.click(screen.getByRole("button", { name: "Show 2 more" })));
				expect(tiles()).toHaveLength(3);
			});
		} finally {
			window.matchMedia = wide;
		}
	});

	test("three cards or fewer have no more button", async () => {
		stubServer([parcel(), flight(), bill()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(3));
			expect(screen.queryByRole("button", { name: /more|fewer/i })).toBeNull();
		});
	});

	test("hiding a card removes it and remembers that on this device", async () => {
		stubServer([parcel(), flight()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(2));
			await act(async () => fireEvent.click(screen.getByRole("button", { name: "Hide this card: Aria wireless headphones" })));
			expect(tiles().map((t) => t.getAttribute("data-life-card"))).toEqual(["flight"]);
			expect(JSON.parse(localStorage.getItem("raven-life-hidden:v1:k") ?? "[]")).toEqual(["package:random-domain.example:SL4482019375GB"]);
		});
		stubServer([parcel(), flight()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(1));
			expect(tiles()[0]!.getAttribute("data-life-card")).toBe("flight");
		});
	});

	test("with every card hidden the strip takes no space, and they come back when asked", async () => {
		stubServer([flight()]);
		hideLifeCard("k", "flight:northwindair.example:NW 417:" + day(6) + ":10:25");
		await scene(async (client) => {
			await settled(client);
			expect(document.querySelector("#life-cards")).toBeNull();
			await act(async () => showAllLifeCards());
			expect(tiles()).toHaveLength(1);
			expect(localStorage.getItem("raven-life-hidden:v1:k")).toBeNull();
		});
	});

	test("nothing found means nothing drawn", async () => {
		stubServer([]);
		await scene(async (client) => {
			await settled(client);
			expect(document.querySelector("#life-cards")).toBeNull();
			expect(document.body.textContent).toBe("");
		});
	});

	test("a failed read means nothing drawn, not an error box", async () => {
		status = 502;
		stubServer([parcel()]);
		await scene(async (client) => {
			await settled(client);
			expect(document.body.textContent).toBe("");
		});
	});

	test("a card that went stale since the server answered is not shown", async () => {
		const left: LifeCard = { ...flight(), departs: { date: day(-1), time: "10:25", offsetMin: 0 } };
		const overdue: LifeCard = { ...bill(), due: { date: day(-5) } };
		stubServer([left, overdue, parcel()]);
		await scene(async () => {
			await waitFor(() => expect(tiles()).toHaveLength(1));
			expect(tiles()[0]!.getAttribute("data-life-card")).toBe("package");
		});
	});

	test("turned off in Settings, it asks the server for nothing", async () => {
		setPref("overview.lifeCards", false);
		stubServer([parcel()]);
		await scene(async () => {
			await new Promise((r) => setTimeout(r, 60));
			expect(urls).toEqual([]);
			expect(document.body.textContent).toBe("");
		});
	});
});
