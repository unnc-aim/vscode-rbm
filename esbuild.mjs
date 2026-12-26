// Bundles the extension into one file, so that a remote server never has to
// install anything: the extension host runs it as it is. The unit tests are
// not bundled: node runs them from the sources, as `pnpm test` says.
import * as esbuild from "esbuild";

const args = process.argv.slice(2);
const production = args.includes("--production");
const watch = args.includes("--watch");

/** @type {esbuild.BuildOptions} */
const extension = {
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node20",
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  external: ["vscode"],
  minify: production,
  sourcemap: !production,
};

if (watch) {
  const context = await esbuild.context(extension);
  await context.watch();
  console.log("Watching src/ for changes");
} else {
  await esbuild.build(extension);
  console.log(`Built dist/extension.js${production ? " for release" : ""}`);
}
