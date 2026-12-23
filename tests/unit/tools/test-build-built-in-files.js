import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { generateBuiltInFiles, ManifestPath } from "../../../tools/build-built-in-files.js";
import { RepoRoot } from "../../helpers/repo-files.js";

describe("the list of built-in files", () => {
    it("names what git holds in public/, as checked in", async () => {
        const checkedIn = readFileSync(path.join(RepoRoot, ManifestPath), "utf8");
        expect(await generateBuiltInFiles(), "run npm run build:built-in-files").toBe(checkedIn);
    });
});
