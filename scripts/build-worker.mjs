#!/usr/bin/env node
/**
 * Bundles the three non-Next entry points into dist/, so the runtime image
 * needs neither tsx nor TypeScript:
 *
 *   worker/index.ts  -> dist/worker.mjs   background jobs, IMAP, schedules
 *   scripts/cli.ts   -> dist/cli.mjs      admin commands (create-invite, set-role, ...)
 *   scripts/migrate.ts -> dist/migrate.mjs  run by the app container before it serves
 *
 * Only first-party code is bundled. npm packages stay external and load from
 * the image's production node_modules, so nothing in pg, sharp or the Agent
 * SDK is rewritten by a bundler. `server-only` is the exception: outside Next
 * it throws unless the react-server condition is set, so it becomes an empty
 * module here (the same thing `tsx --conditions=react-server` achieves in dev).
 *
 * The build fails if the bundles import a package that isn't in
 * "dependencies": better a red build than a container that crash-loops.
 */
import { builtinModules } from "node:module";
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const prodDeps = new Set(Object.keys(pkg.dependencies ?? {}));
const builtins = new Set(builtinModules);

const serverOnly = {
  name: "server-only-noop",
  setup(build) {
    build.onResolve({ filter: /^server-only$/ }, () => ({ path: "server-only", namespace: "noop" }));
    build.onLoad({ filter: /.*/, namespace: "noop" }, () => ({ contents: "", loader: "js" }));
  },
};

const result = await esbuild.build({
  absWorkingDir: root,
  entryPoints: { worker: "worker/index.ts", cli: "scripts/cli.ts", migrate: "scripts/migrate.ts" },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  splitting: false,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  tsconfig: "tsconfig.json",
  sourcemap: true,
  metafile: true,
  logLevel: "warning",
  plugins: [serverOnly],
  banner: {
    // CommonJS dependencies sometimes reach for `require` from inside an ESM scope.
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

const externals = new Set();
for (const output of Object.values(result.metafile.outputs)) {
  for (const imp of output.imports ?? []) {
    if (!imp.external || imp.path.startsWith("node:") || builtins.has(imp.path)) continue;
    const parts = imp.path.split("/");
    externals.add(imp.path.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]);
  }
}
const missing = [...externals].filter((n) => !prodDeps.has(n)).sort();
if (missing.length) {
  console.error(`[build-worker] imported at runtime but not in "dependencies": ${missing.join(", ")}`);
  process.exit(1);
}
for (const [file, out] of Object.entries(result.metafile.outputs)) {
  if (file.endsWith(".mjs")) console.log(`[build-worker] ${file} (${Math.round(out.bytes / 1024)} KB)`);
}
console.log(`[build-worker] external packages: ${[...externals].sort().join(", ")}`);
