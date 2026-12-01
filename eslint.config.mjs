// ESLint baseline for ABCarus.
//
// Goal: catch real bugs (undefined names, unused bindings, duplicated keys,
// unreachable code) without reformatting the codebase. Formatting is only
// checked on the paths listed in .prettierignore-aware `format:check` later;
// lint must stay green on `npm run lint`.
import js from "@eslint/js";
import globals from "globals";

const MAIN_AND_TOOLS = [
  "src/main/**/*.js",
  "src/common/**/*.js",
  "src/version.js",
  "src/preload.js",
  "src/shared/**/*.cjs",
  "devtools/**/*.cjs",
  "devtools/**/*.js",
  "scripts/**/*.cjs",
  "scripts/**/*.js",
];

export default [
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      "kitchen/**",
      "output/**",
      "third_party/**",
      "assets/**",
      "docs/**",
      ".playwright-cli/**",
      "devtools/**/fixtures/**",
      "scripts/local/**",
      "src/renderer/vendor/**",
    ],
  },
  {
    linterOptions: {
      // The codebase carries legacy eslint-disable comments for rules that are
      // not part of this baseline (no-console, import/*). Flagging them as
      // unused would drown the real findings.
      reportUnusedDisableDirectives: "off",
    },
  },
  js.configs.recommended,
  {
    // Main process, preload and the Node-side tooling are CommonJS.
    files: MAIN_AND_TOOLS,
    languageOptions: {
      sourceType: "commonjs",
      globals: { ...globals.node, structuredClone: "readonly" },
    },
  },
  {
    // The renderer is a browser ESM bundle (no Node built-ins; sandboxed preload).
    files: ["src/renderer/**/*.js", "src/renderer/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.browser },
    },
  },
  {
    files: ["**/*.mjs", "src/shared/**/*.js"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  {
    rules: {
      // Errors that indicate a real bug in this codebase.
      "no-undef": "error",
      // Baseline: unused bindings are reported but do not block CI yet; the
      // list is tracked as a cleanup backlog. Undefined names stay fatal.
      "no-unused-vars": ["warn", {
        args: "after-used",
        argsIgnorePattern: "^_",
        caughtErrors: "none",
        varsIgnorePattern: "^_",
      }],
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-dupe-class-members": "error",
      "no-unreachable": "error",
      "no-fallthrough": "error",
      "no-self-assign": "error",
      "no-self-compare": "error",
      "no-unsafe-negation": "error",
      "no-unsafe-optional-chaining": "error",
      "use-isnan": "error",
      "valid-typeof": "error",

      // Noisy rules that are not worth a baseline fight today.
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-cond-assign": ["error", "except-parens"],
      "no-control-regex": "off",
      "no-func-assign": "off",
      "no-inner-declarations": "off",
      "no-useless-escape": "off",
      "no-useless-assignment": "off",
      "no-prototype-builtins": "off",
    },
  },
];
