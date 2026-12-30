import type { Area } from "react-easy-crop";

/** Crops an image in the browser and returns a JPEG at most `maxWidth` wide. */
export async function getCroppedImg(
    imageSrc: string,
    pixelCrop: Area,
    maxWidth: number,
): Promise<Blob> {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = imageSrc;
    await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
    });

    const scale = Math.min(1, maxWidth / pixelCrop.width);
    const outW = Math.round(pixelCrop.width * scale);
    const outH = Math.round(pixelCrop.height * scale);

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to get canvas context");

    // JPEG has no transparency: without this, transparent areas turn black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(
        image,
        pixelCrop.x,
        pixelCrop.y,
        pixelCrop.width,
        pixelCrop.height,
        0,
        0,
        outW,
        outH,
    );

    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) throw new Error("Failed to export cropped image");
    return blob;
}
