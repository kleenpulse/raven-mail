export function sendLaterOn(): boolean {
	return Boolean(process.env.RAVEN_DESKTOP_BUILD);
}
