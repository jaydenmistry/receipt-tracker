"use client";

import { LazyMotion, MotionConfig } from "motion/react";

const features = () => import("./motion-features").then((mod) => mod.default);

/**
 * Motion for the app shell: `m.*` components only (strict), with the feature
 * bundle loaded after first paint, and Reduce Motion honoured everywhere
 * (transforms are skipped, opacity still animates).
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={features} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
