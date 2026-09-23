/**
 * Did the mail server that received this message vouch for the From address?
 *
 * Anyone can type any From address, so a forwarded receipt is only trusted
 * when the receiving server's Authentication-Results header says the sender's
 * domain authenticated it: DMARC passed for that domain, or a DKIM signature
 * from that domain (or its parent) passed.
 *
 * Only the TOPMOST Authentication-Results header from the trusted receiver
 * counts. A sender can put a fake one lower in the message; the receiver adds
 * its own above everything the sender wrote.
 */

export interface HeaderLine {
  key: string;
  line: string;
}

const TRUSTED_RECEIVERS = ["mx.google.com"];

function domainOf(address: string): string {
  return address.slice(address.lastIndexOf("@") + 1).toLowerCase();
}

/** True if `d` is `fromDomain` or a parent domain of it (relaxed alignment). */
function aligned(d: string, fromDomain: string): boolean {
  const x = d.toLowerCase().replace(/^@/, "").replace(/\.$/, "");
  return x !== "" && (fromDomain === x || fromDomain.endsWith(`.${x}`));
}

export function topAuthResults(headerLines: readonly HeaderLine[], receivers = TRUSTED_RECEIVERS): string | null {
  for (const h of headerLines) {
    if (h.key.toLowerCase() !== "authentication-results") continue;
    // "Authentication-Results: mx.google.com; dkim=pass ..." possibly folded.
    const value = h.line.replace(/^[^:]*:\s*/, "").replace(/\r?\n[ \t]+/g, " ");
    const authserv = value.split(";", 1)[0]!.trim().toLowerCase();
    // The first header is the receiver's own; anything else above it means
    // this isn't a message the trusted receiver stamped.
    return receivers.includes(authserv) ? value : null;
  }
  return null;
}

export function senderVerified(headerLines: readonly HeaderLine[], fromAddress: string, receivers = TRUSTED_RECEIVERS): boolean {
  if (!fromAddress.includes("@")) return false;
  const value = topAuthResults(headerLines, receivers);
  if (!value) return false;
  const fromDomain = domainOf(fromAddress);
  for (const clause of value.split(";").slice(1)) {
    const c = clause.trim().toLowerCase();
    const result = /^(dmarc|dkim)=(\w+)/.exec(c);
    if (!result || result[2] !== "pass") continue;
    if (result[1] === "dmarc") {
      const hf = /header\.from=([^\s;]+)/.exec(c)?.[1];
      if (hf && aligned(hf, fromDomain)) return true;
    } else {
      const d = /header\.(?:i|d)=([^\s;]+)/.exec(c)?.[1];
      if (d && aligned(d.slice(d.lastIndexOf("@") + 1), fromDomain)) return true;
    }
  }
  return false;
}
