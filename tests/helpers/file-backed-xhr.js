import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// jsdom makes utils.loadData take the browser branch, so back XMLHttpRequest
// with the files the dev server would serve, at the page's origin or relative
// to it, or those a file: URL names.
export class FileBackedXhr {
    open(_method, url) {
        this._url = url;
    }

    overrideMimeType() {}

    send() {
        const url = this._url.startsWith(`${location.origin}/`) ? this._url.slice(location.origin.length) : this._url;
        const served = path.join(RepoRoot, "public", url);
        const file = url.startsWith("file:")
            ? fileURLToPath(url)
            : existsSync(served)
              ? served
              : path.join(RepoRoot, url);
        try {
            this.response = new Uint8Array(readFileSync(file));
            this.status = 200;
        } catch {
            this.status = 404;
        }
        this.onload();
    }
}
