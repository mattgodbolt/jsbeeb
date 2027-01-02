import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

import { filesUnder, RepoRoot } from "../helpers/repo-files.js";

const AssetFolders = ["public/econet", "public/sounds", "public/teletext"];
const BuiltAsItPacks = "bundle/";
const Manifest = JSON.parse(readFileSync(path.join(RepoRoot, "package.json"), "utf8"));

function packedFiles() {
    const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
        cwd: RepoRoot,
        encoding: "utf8",
    });
    return JSON.parse(output)[0].files.map(({ path }) => path);
}

describe("the npm package", () => {
    it("carries the sounds, the Econet file server and the teletext pages", () => {
        expect(packedFiles()).toEqual(expect.arrayContaining(AssetFolders.flatMap(filesUnder)));
    });

    it("carries every module its exports name", () => {
        const named = Object.values(Manifest.exports)
            .map((target) => path.posix.normalize(target))
            .filter((target) => !target.includes("*") && !target.startsWith(BuiltAsItPacks));
        expect(packedFiles()).toEqual(expect.arrayContaining(named));
    });

    it.each([
        ["jsbeeb", "src/index.js"],
        ["jsbeeb/web", "src/web/index.js"],
        ["jsbeeb/basic", "src/exports/basic.js"],
        ["jsbeeb/keymap", "src/exports/keymap.js"],
        ["jsbeeb/sound", "src/exports/sound.js"],
        ["jsbeeb/src/web/build-machine.js", "src/web/build-machine.js"],
    ])("resolves %s in plain Node", (specifier, file) => {
        const resolved = execFileSync(
            "node",
            ["--input-type=module", "-e", `console.log(import.meta.resolve(${JSON.stringify(specifier)}))`],
            { cwd: RepoRoot, encoding: "utf8" },
        ).trim();
        expect(resolved).toBe(pathToFileURL(path.join(RepoRoot, file)).href);
    });
});
