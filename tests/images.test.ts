import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { hammingHex, pixelsToJpeg, processImage, sniff, uprightPixels } from "@/lib/images";

/**
 * A made-up receipt the way an iPhone stores a photo: HEVC, in tiles, on its
 * side with a note to turn it. Upright it's 600 x 800, on a brown table with
 * blue in the top left corner. (Made with libheif's heif-enc --cut-tiles 256.)
 */
const IPHONES = readFileSync("tests/fixtures/sideways.heic");

/** Which corners of a picture are blue: top left, top right, bottom left, bottom right. */
async function blueCorners(jpeg: Buffer) {
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => data.subarray((y * info.width + x) * info.channels).subarray(0, 3);
  const [right, bottom] = [info.width - 20, info.height - 20];
  return [at(20, 20), at(right, 20), at(20, bottom), at(right, bottom)].map(([r, , b]) => b! > r! + 80);
}

describe("photos in an iPhone's own format", () => {
  it("open the right way up", async () => {
    expect(sniff(IPHONES)).toBe("heic");
    const { display, thumb, width, height, longSide, dhash } = await processImage(IPHONES, "heic");
    expect([width, height, longSide]).toEqual([600, 800, 800]);
    expect(await blueCorners(display)).toEqual([true, false, false, false]);
    expect(await blueCorners(thumb)).toEqual([true, false, false, false]);
    // The same photo sent as a JPEG is still seen to be the same one.
    expect(hammingHex(dhash, (await processImage(display, "jpeg")).dhash)).toBeLessThanOrEqual(2);
  });

  it("can be cut up", async () => {
    const p = await uprightPixels(IPHONES, "heic");
    expect([p.width, p.height, p.channels]).toEqual([600, 800, 3]);
    expect(await blueCorners(await pixelsToJpeg(p, p.channels))).toEqual([true, false, false, false]);
  });

  it("are refused when there's no picture left in them, and the log says why", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // Cut off where the picture starts: how big it is can still be read.
    await expect(processImage(IPHONES.subarray(0, IPHONES.indexOf("mdat") + 4), "heic")).rejects.toThrow();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Couldn't open a heic"), expect.any(Error));
    log.mockRestore();
  });

  it("aren't mixed up with AVIF, whichever name that goes by", async () => {
    const avif = await sharp({ create: { width: 60, height: 90, channels: 3, background: "#1f5fd0" } }).avif().toBuffer();
    expect(sniff(avif)).toBe("avif");
    avif.write("mif1", 8);
    expect(sniff(avif)).toBe("avif");
    expect(await processImage(avif, "avif")).toMatchObject({ width: 60, height: 90 });
  });
});
