import browserslistToEsbuild from "browserslist-to-esbuild";
import { defineConfig } from "vite";

export default defineConfig({
    base: "./",
    publicDir: false,
    build: {
        target: browserslistToEsbuild(),
        lib: { entry: "src/web/index.js", formats: ["es"], fileName: "index" },
        // create-beeb.js finds public/ relative to its own URL, so this has to be as deep in the package as src/web.
        outDir: "bundle/web",
        license: { fileName: "licenses.md" },
        sourcemap: true,
        // The package has src/ beside the maps.
        rolldownOptions: { output: { sourcemapExcludeSources: true } },
    },
});
