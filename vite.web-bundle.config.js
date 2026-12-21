import browserslistToEsbuild from "browserslist-to-esbuild";
import { defineConfig } from "vite";

// Vite would copy each built-in file into the bundle's own assets; with its URL's literal in brackets, which only Vite
// looks for, the URL comes out as written, finding the file in public/ beside the bundle as other bundlers can.
const keepBuiltInFileUrls = {
    name: "keep-built-in-file-urls",
    enforce: "pre",
    transform(code, id) {
        if (!id.endsWith("/src/web/built-in-files.js")) return null;
        // Each line stays where it was, which is as much as the map of a generated list needs.
        return { code: code.replace(/new URL\(("[^"]+")/g, "new URL(($1)"), map: null };
    },
};

export default defineConfig({
    base: "./",
    publicDir: false,
    plugins: [keepBuiltInFileUrls],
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
