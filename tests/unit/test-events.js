import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const RepoRoot = fileURLToPath(new URL("../..", import.meta.url));

function sources(folder) {
    return readdirSync(path.join(RepoRoot, folder), { recursive: true })
        .filter((name) => name.endsWith(".js"))
        .map((name) => {
            const file = path.posix.join(folder, name.split(path.sep).join("/"));
            return { file, text: readFileSync(path.join(RepoRoot, file), "utf8") };
        });
}

const ourTypes = (files) =>
    files.flatMap(({ text }) =>
        [...text.matchAll(/extends Event \{\s*static type = "([^"]+)";/g)].map(([, type]) => type),
    );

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
        const bare = new RegExp(
            String.raw`(?:addEventListener|removeEventListener|new Event)\(\s*"(${types.join("|")})"`,
        );
        expect(code.filter(({ text }) => bare.test(text)).map(({ file }) => file)).toEqual([]);
    });
});
