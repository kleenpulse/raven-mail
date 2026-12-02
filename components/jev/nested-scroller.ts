function scrollsY(p: Element): boolean {
	const { overflowX, overflowY } = getComputedStyle(p);
	if (overflowY === "scroll") return true;
	if (overflowY !== "auto") return false;
	if (overflowX === "hidden" || overflowX === "clip") return p.scrollHeight > p.clientHeight;
	return true;
}

export function isNestedScroller(el: Element): boolean {
	for (let p = el.parentElement; p && p.tagName !== "MAIN"; p = p.parentElement) {
		if (scrollsY(p)) return true;
	}
	return false;
}
