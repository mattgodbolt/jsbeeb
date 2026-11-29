import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Every file under `folder`, as a path from the repository's root with forward slashes. */
export function filesUnder(folder) {
    return readdirSync(path.join(RepoRoot, folder), { recursive: true })
        .map((name) => path.posix.join(folder, name.split(path.sep).join("/")))
        .filter((file) => statSync(path.join(RepoRoot, file)).isFile());
}
