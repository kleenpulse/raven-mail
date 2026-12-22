export type PageColor = { color: string; dark: boolean };

let canvas: CanvasRenderingContext2D | null | undefined;

export function toPageColor(r: number, g: number, b: number): PageColor {
	const color = `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
	return { color, dark: 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 };
}

export function pageColor(): PageColor | null {
	canvas ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
	if (!canvas) return null;
	canvas.globalCompositeOperation = "source-over";
	canvas.fillStyle = "#ffffff";
	canvas.fillRect(0, 0, 1, 1);
	canvas.fillStyle = getComputedStyle(document.body).backgroundColor;
	canvas.fillRect(0, 0, 1, 1);
	const [r = 0, g = 0, b = 0] = canvas.getImageData(0, 0, 1, 1).data;
	return toPageColor(r, g, b);
}
