export type NoticeItem = { uid: string; from: string; subject: string };

export function noticeText(items: readonly NoticeItem[], label?: string): { title: string; body: string } {
	const lines = (first: string) => [first, label].filter(Boolean).join("\n");
	if (items.length === 1) {
		const [item] = items;
		return { title: item!.from || "New message", body: lines(item!.subject || "(no subject)") };
	}
	return { title: `${items.length} new messages`, body: lines([...new Set(items.map((item) => item.from).filter(Boolean))].slice(0, 3).join(", ")) };
}
