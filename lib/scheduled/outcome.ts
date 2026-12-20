export type SendFailure = "sign-in" | "refused" | "retry" | "unsure";

const SIGN_IN = new Set(["EAUTH", "ENOAUTH", "EOAUTH2"]);

function read(err: unknown): { code: string; responseCode: number } {
	const e = (typeof err === "object" && err !== null ? err : {}) as { code?: unknown; responseCode?: unknown };
	return {
		code: typeof e.code === "string" ? e.code : "",
		responseCode: typeof e.responseCode === "number" ? e.responseCode : 0,
	};
}

export function failureOf(err: unknown): SendFailure {
	const { code, responseCode } = read(err);
	if (SIGN_IN.has(code)) return "sign-in";
	if (code === "EDNS") return "retry";
	if (code === "EENVELOPE" || code === "EMESSAGE") return responseCode >= 400 && responseCode < 500 ? "retry" : "refused";
	return "unsure";
}

export function connectFailure(err: unknown): "sign-in" | "offline" {
	return SIGN_IN.has(read(err).code) ? "sign-in" : "offline";
}
