import { readFileSync } from "node:fs";
import path from "node:path";
import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";

import { generateBuiltInFiles, ManifestPath, trackedFiles } from "../../../tools/build-built-in-files.js";
import { RepoRoot } from "../../helpers/repo-files.js";

describe("the list of built-in files", () => {
    it("names what git holds in public/, as checked in", async () => {
        const checkedIn = readFileSync(path.join(RepoRoot, ManifestPath), "utf8");
        expect(await generateBuiltInFiles(), "run npm run build:built-in-files").toBe(checkedIn);
    });

    it("is as Prettier leaves it, however long a name", async () => {
        const generated = await generateBuiltInFiles([...trackedFiles(), `roms/${"long".repeat(40)}.rom`]);
        const options = { ...(await resolveConfig(ManifestPath, { editorconfig: true })), filepath: ManifestPath };
        expect(await format(generated, options)).toBe(generated);
    });
});
