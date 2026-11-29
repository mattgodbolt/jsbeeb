import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import { filesUnder, RepoRoot } from "../helpers/repo-files.js";

const PeripheralDataFolders = ["public/econet", "public/teletext"];

function packedFiles() {
    const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
        cwd: RepoRoot,
        encoding: "utf8",
    });
    return JSON.parse(output)[0].files.map(({ path }) => path);
}

describe("the npm package", () => {
    it("carries the Econet file server and the teletext pages", () => {
        expect(packedFiles()).toEqual(expect.arrayContaining(PeripheralDataFolders.flatMap(filesUnder)));
    });
});
