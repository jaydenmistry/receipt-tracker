declare module "heic-convert" {
  interface Options {
    buffer: Buffer | Uint8Array | ArrayBuffer;
    format: "JPEG" | "PNG";
    quality?: number;
  }
  const convert: (options: Options) => Promise<ArrayBuffer>;
  export default convert;
}
