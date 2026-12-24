import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * A bank connection's access token, encrypted before it goes in the database
 * (and so into backups). Bound to its connection, so one can't be swapped for another.
 */

const keyFrom = (secret: string) => Buffer.from(hkdfSync("sha256", secret, "", "receipts bank token v1", 32));

export function seal(token: string, secret: string, boundTo: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  c.setAAD(Buffer.from(boundTo));
  const body = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** Throws if it was changed, or sealed with another key or for another connection. */
export function open(sealed: string, secret: string, boundTo: string): string {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("not a sealed token");
  const d = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  d.setAAD(Buffer.from(boundTo));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}
