import compat from "eslint-plugin-compat";
import prettier from "eslint-plugin-prettier";
import eslintConfigPrettier from "eslint-config-prettier";
import js from "@eslint/js";
import globals from "globals";

export default [
    {
        ignores: ["lib/", "out/", "dist/", "bundle/", "public/worklets/", "examples/*/dist/", "coverage/"],
    },
    js.configs.recommended,
    eslintConfigPrettier,
    {
        plugins: { prettier },
        languageOptions: {
            parserOptions: {
                ecmaVersion: "latest",
                sourceType: "module",
            },
            globals: {
                ...globals.browser,
                ...globals.node,
            },
        },
        rules: {
            "no-unused-vars": [
                "error",
                {
                    varsIgnorePattern: "^_",
                    argsIgnorePattern: "^_",
                    caughtErrorsIgnorePattern: "^_",
                },
            ],
        },
    },
    // The core of the emulator runs headless as well as in the page, so it sees only what node and
    // browsers share; the browser belongs to src/web, src/main.js and the vendored GL debugger.
    {
        files: ["src/**/*.js"],
        ignores: ["src/web/**", "src/app/**", "src/main.js", "src/lib/**"],
        languageOptions: { globals: { ...globals.node, ...globals["shared-node-browser"] } },
    },
    {
        files: ["src/loader.js"],
        languageOptions: { globals: { XMLHttpRequest: "readonly" } },
    },
    {
        files: ["src/web/browser-floor.js"],
        languageOptions: {
            ecmaVersion: 5,
            sourceType: "script",
            parserOptions: { ecmaVersion: 5, sourceType: "script" },
        },
    },
    {
        files: ["src/**/*.js"],
        ignores: ["src/app/**"],
        plugins: { compat },
        rules: { "compat/compat": "error" },
        // jsbeeb names its own Scheduler instances `scheduler`, which the rule takes for the browser global.
        settings: { lintAllEsApis: true, polyfills: ["scheduler"] },
    },
];
