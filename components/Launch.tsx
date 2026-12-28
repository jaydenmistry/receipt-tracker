import { LAUNCH_SCRIPT } from "@/lib/launch";

/**
 * The installed app's launch screen: the icon prints its receipt, then the app
 * shows through. It starts out looking exactly like the picture iPhones show
 * while the page loads (scripts/make-launch-images.mjs photographs this), so
 * it only plays once the page is there and never waits for anything.
 * Hidden unless LAUNCH_SCRIPT says so; the motion is in globals.css.
 */
export function Launch({ nonce }: { nonce?: string }) {
  return (
    <>
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: LAUNCH_SCRIPT }} />
      <div className="launch" aria-hidden="true">
        <div className="launch-glow" />
        <div className="launch-icon">
          <svg viewBox="0 0 512 512">
            <defs>
              <linearGradient id="launch-tile" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#5b8def" />
                <stop offset="1" stopColor="#2b5fd0" />
              </linearGradient>
            </defs>
            <rect width="512" height="512" rx="112" fill="url(#launch-tile)" />
          </svg>
          {/* The torn edge stays put, like a printer's teeth, and the paper feeds up past it. */}
          <div className="launch-slot">
            <svg className="launch-paper" viewBox="144 104 224 556" fill="#2b5fd0">
              <rect x="144" y="104" width="224" height="600" rx="14" fill="#fff" />
              {/* The icon's four lines, and the same four again further down. */}
              {[0, 252].map((y) => (
                <g key={y} transform={`translate(0 ${y})`}>
                  <rect x="198" y="160" width="116" height="16" rx="8" opacity="0.85" />
                  <rect x="198" y="204" width="80" height="16" rx="8" opacity="0.45" />
                  <rect x="198" y="248" width="116" height="16" rx="8" opacity="0.45" />
                  <rect x="198" y="304" width="116" height="22" rx="11" />
                </g>
              ))}
            </svg>
          </div>
        </div>
        <p className="launch-name">Receipts</p>
      </div>
    </>
  );
}
