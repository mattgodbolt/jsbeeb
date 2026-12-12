import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The bytes of `url`, a `file:` URL or a path. A path is looked for under `public/` first, then as given, both from
 * `basePath`. When that is null both are from the working directory, and this package's own `public/` comes last.
 */
export function readLocalFile(url, basePath) {
    if (url.startsWith("file:")) return readFileSync(fileURLToPath(url));
    if (basePath) {
        const publicPath = path.join(basePath, "public", url);
        if (existsSync(publicPath)) return readFileSync(publicPath);
        return readFileSync(path.join(basePath, url));
    }
    if (url[0] === "/") url = `.${url}`;
    if (existsSync(`public/${url}`)) return readFileSync(`public/${url}`);
    const packagePath = path.join(import.meta.dirname, "../public", url);
    return readFileSync(existsSync(url) || !existsSync(packagePath) ? url : packagePath);
}
