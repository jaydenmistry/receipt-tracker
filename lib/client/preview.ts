import { isBlurry, sharpness } from "@/lib/photo/sharpness";

/**
 * A small copy of a photo, for the screen. Showing one as it comes from the
 * camera (12 to 48 megapixels) freezes the page for half a second or more,
 * just when someone is tapping what's next to it. Null: this browser can't
 * open it (a PDF, or HEIC outside Safari). `blurry`: too much so to read.
 */
export async function smallCopy(file: File, longSide = 1200): Promise<{ url: string; blurry: boolean } | null> {
  try {
    const bitmap = await createImageBitmap(file); // decoded in the background, the right way up
    const k = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * k));
    canvas.height = Math.max(1, Math.round(bitmap.height * k));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
    if (!blob) return null;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const grey = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < grey.length; i++) grey[i] = (data[i * 4]! * 3 + data[i * 4 + 1]! * 6 + data[i * 4 + 2]!) / 10;
    return { url: URL.createObjectURL(blob), blurry: isBlurry(sharpness(grey, canvas.width, canvas.height)) };
  } catch {
    return null;
  }
}
