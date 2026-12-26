// ESLint flat config for TypeScript projects.
// Division of labor: ESLint owns code quality, Prettier owns formatting
// (see .prettierrc in the same directory) — do not add formatting rules here.
// eslint.config.ts is read as TypeScript through jiti, a dev dependency.
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

/** What Node gives a program of this one, beyond the language. */
const NODE: Record<string, "readonly"> = {
  AbortSignal: "readonly",
  Buffer: "readonly",
  clearInterval: "readonly",
  clearTimeout: "readonly",
  console: "readonly",
  fetch: "readonly",
  process: "readonly",
  setInterval: "readonly",
  setTimeout: "readonly",
};

export default tseslint.config(
  // What is built is not read.
  { ignores: ["dist", "out", "node_modules"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: NODE } },
);
