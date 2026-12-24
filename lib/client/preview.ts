/**
 * A small copy of a photo, for the screen. Showing one as it comes from the
 * camera (12 to 48 megapixels) freezes the page for half a second or more,
 * just when someone is tapping what's next to it. Null: this browser can't
 * open it (a PDF, or HEIC outside Safari).
 */
export async function smallCopy(file: File, longSide = 1200): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file); // decoded in the background, the right way up
    const k = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * k));
    canvas.height = Math.max(1, Math.round(bitmap.height * k));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
    return blob && URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
