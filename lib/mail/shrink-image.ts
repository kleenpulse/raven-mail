const MAX_EDGE = 2048;
const QUALITY = 0.82;

export const SHRINKABLE = /^image\/(jpeg|png|webp)$/i;

export function shrunkSize(width: number, height: number, max = MAX_EDGE): { width: number; height: number } {
	const scale = Math.min(1, max / Math.max(width, height, 1));
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function shrunkName(name: string): string {
	const base = name.replace(/\.[^.]+$/, "").trim() || "photo";
	return `${base}.jpg`;
}

export async function shrinkImage(file: File): Promise<File | null> {
	try {
		const bitmap = await createImageBitmap(file);
		const { width, height } = shrunkSize(bitmap.width, bitmap.height);
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		if (!ctx) return null;
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, width, height);
		ctx.drawImage(bitmap, 0, 0, width, height);
		bitmap.close();
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
		if (!blob || blob.size >= file.size) return null;
		return new File([blob], shrunkName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
	} catch {
		return null;
	}
}
