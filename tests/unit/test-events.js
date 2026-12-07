import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { NoticeEvent } from "../../src/notice.js";
import { AudioStateEvent } from "../../src/web/audio-handler.js";
import { LightsEvent } from "../../src/web/lights.js";
import { LoadFailureEvent } from "../../src/web/machine-operations.js";
import { filesUnder, RepoRoot } from "../helpers/repo-files.js";

const sources = (folder) =>
    filesUnder(folder)
        .filter((file) => file.endsWith(".js"))
        .map((file) => ({ file, text: readFileSync(path.join(RepoRoot, file), "utf8") }));

// The doc names these before an event has the type: `error` is new, and `reset` is ResetEvent's `machine-reset`.
const NotYetBuilt = ["error", "reset"];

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
        const bare = new RegExp(
            String.raw`(?:addEventListener|removeEventListener|new (?:Custom)?Event)\(\s*"(${types.join("|")})"`,
        );
        expect(code.filter(({ text }) => bare.test(text)).map(({ file }) => file)).toEqual([]);
    });

    it("include the events docs/embedding.md promises a page, by the names it gives", () => {
        const library = readFileSync(path.join(RepoRoot, "docs/embedding.md"), "utf8").split("### Library")[1];
        expect(types.filter((type) => NotYetBuilt.includes(type))).toEqual([]);
        const promised = [...library.match(/Events:([^.]*)\./)[1].matchAll(/`(\w+)`/g)].map(([, name]) => name);
        expect([NoticeEvent, LoadFailureEvent, AudioStateEvent, LightsEvent].map(({ type }) => type)).toEqual(
            promised.filter((name) => !NotYetBuilt.includes(name)),
        );
    });
});
