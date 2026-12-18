export type LifeKind = "package" | "flight" | "bill";

export type LifeBasis = "markup" | "text";

export type LifeMoment = {
	date: string;
	time?: string;
	offsetMin?: number;
};

export type LifeMail = {
	folder: string;
	uid: string;
	messageId?: string;
	subject: string;
	from: { name: string; address: string };
	date: string;
};

export type PackageStatus = "ordered" | "shipped" | "out" | "delivered";

export type LifeAmount = { value: string; currency: string };

export type PackageFact = {
	kind: "package";
	basis: LifeBasis;
	status?: PackageStatus;
	tracking?: string;
	carrier?: string;
	order?: string;
	item?: string;
	arrives?: LifeMoment;
};

export type FlightFact = {
	kind: "flight";
	basis: "markup";
	flight?: string;
	from?: string;
	to?: string;
	departs: LifeMoment;
	arrives?: LifeMoment;
	confirmation?: string;
};

export type BillFact = {
	kind: "bill";
	basis: LifeBasis;
	due: LifeMoment;
	amount?: LifeAmount;
};

export type LifeFact = PackageFact | FlightFact | BillFact;

export type LifeCard = LifeFact & { id: string; mail: LifeMail };

export type LifeResponse = { cards: LifeCard[]; read: number; skipped: number };

export const LIFE_LIMITS = {
	read: 24,
	bodyBytes: 128 * 1024,
	html: 300_000,
	text: 20_000,
	scripts: 64,
	blocks: 8,
	blockChars: 64_000,
	depth: 8,
	nodes: 400,
	perMail: 4,
	cards: 12,
	folded: 3,
	foldedNarrow: 1,
} as const;

export const LIFE_WINDOWS = {
	packageDays: 14,
	deliveredDays: 2,
	billPastDays: 3,
} as const;
