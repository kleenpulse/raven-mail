export const PERSON_PARAM = "a";
export const ADDRESS_MAX = 320;

const BARE_ADDRESS = /^[^\s@<>",;]+@[^\s@<>",;]+$/;

export function cleanAddress(raw: string | null | undefined): string | null {
	const address = (raw ?? "").trim().toLowerCase();
	if (address.length > ADDRESS_MAX || !BARE_ADDRESS.test(address)) return null;
	return address;
}

export function personLink(address: string): string {
	return `/people?${new URLSearchParams({ [PERSON_PARAM]: address.trim().toLowerCase() })}`;
}

export function searchLink(address: string): string {
	return `/mail?${new URLSearchParams({ q: address })}`;
}
