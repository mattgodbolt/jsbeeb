import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The bytes of `url`, a `file:` URL or a path. A path is looked for under `public/` first, then as given, both from
 * `basePath`, or from the working directory when it is null.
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
    return readFileSync(url);
}
