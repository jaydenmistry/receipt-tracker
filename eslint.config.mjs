import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: { "@next/next/no-img-element": "off" } },
  {
    // Too new for some of the phones the app has to run on (iOS 16.4, Chrome 111), and nothing fills them in.
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Map", property: "groupBy", message: "iPhones only have it from iOS 17.4 on. Use lib/group-by." },
        { object: "Object", property: "groupBy", message: "iPhones only have it from iOS 17.4 on. Use lib/group-by." },
        { object: "Promise", property: "withResolvers", message: "iPhones only have it from iOS 17.4 on." },
        { object: "Promise", property: "try", message: "iPhones only have it from iOS 18.2 on." },
        { object: "Array", property: "fromAsync", message: "Chrome only has it from 121 on." },
      ],
    },
  },
  globalIgnores([".next/**", "dist/**", "drizzle/**", "public/sw.js", "next-env.d.ts"]),
]);
