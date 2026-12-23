#!/usr/bin/env node
/**
 * Builds each audio worklet into a single file under public/, which the package ships so that a page's own bundler can
 * copy it as it is, or a page's `assets` can serve it. The site's own build bundles the worklets itself.
 */

import browserslistToEsbuild from "browserslist-to-esbuild";
import path from "node:path";
import { build } from "vite";

import { Worklets } from "../src/web/worklets.js";

for (const { file, source } of Object.values(Worklets)) {
    await build({
        configFile: false,
        publicDir: false,
        logLevel: "warn",
        build: {
            target: browserslistToEsbuild(),
            outDir: path.join("public", path.dirname(file)),
            emptyOutDir: false,
            lib: { entry: source, formats: ["es"], fileName: () => path.basename(file) },
        },
    });
    console.log(`Wrote public/${file}`);
}
