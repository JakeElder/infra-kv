import { $ } from "bun";

await $`bun run clean`;

await Bun.build({
  entrypoints: ["src/index.ts"],
  outdir: "dist",
  target: "node",
  format: "esm",
  packages: "external",
});

await Bun.build({
  entrypoints: ["src/runtime-config/index.ts"],
  outdir: "dist/runtime-config",
  target: "node",
  format: "esm",
  packages: "external",
});

await Bun.build({
  entrypoints: ["src/runtime-config/react.ts"],
  outdir: "dist/runtime-config",
  target: "browser",
  format: "esm",
  packages: "external",
  banner: '"use client";',
});

await $`tsc -p tsconfig.build.json`;
