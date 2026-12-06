import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { filesUnder, RepoRoot } from "../helpers/repo-files.js";

const AlsoTheDomsTypes = ["error"];

const sources = (folder) =>
    filesUnder(folder)
        .filter((file) => file.endsWith(".js"))
        .map((file) => ({ file, text: readFileSync(path.join(RepoRoot, file), "utf8") }));

const ourTypes = (files) =>
    files.flatMap(({ text }) => [...text.matchAll(/static type = "([^"]+)";/g)].map(([, type]) => type));

describe("our own events", () => {
    const src = sources("src");
    const types = ourTypes(src);
    const code = [...src, ...sources("tests")];

    it("are classes, each with a type of its own", () => {
        expect(types).toContain("notice");
        expect(new Set(types).size).toBe(types.length);
        expect(src.filter(({ text }) => text.includes("new CustomEvent(")).map(({ file }) => file)).toEqual([]);
    });

    it("are named by their class, not by a bare string", () => {
        const ownNames = types.filter((type) => !AlsoTheDomsTypes.includes(type));
        const bare = new RegExp(
            String.raw`(?:addEventListener|removeEventListener|new (?:Custom)?Event)\(\s*"(${ownNames.join("|")})"`,
        );
        expect(code.filter(({ text }) => bare.test(text)).map(({ file }) => file)).toEqual([]);
    });
});
