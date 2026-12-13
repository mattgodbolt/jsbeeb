import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { MicrophoneEvent } from "../../src/web/analogue-inputs.js";
import { NoticeEvent } from "../../src/notice.js";
import { AudioStateEvent } from "../../src/web/audio-handler.js";
import { LightsEvent } from "../../src/web/lights.js";
import { LoadFailureEvent, MachineErrorEvent, ResetEvent } from "../../src/web/beeb.js";
import { filesUnder, RepoRoot } from "../helpers/repo-files.js";

const sources = (folder) =>
    filesUnder(folder)
        .filter((file) => file.endsWith(".js"))
        .map((file) => ({ file, text: readFileSync(path.join(RepoRoot, file), "utf8") }));

// The page's and a script element's own error events share MachineErrorEvent's name.
const TheDomsOwn = ["error"];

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
        const ours = types.filter((type) => !TheDomsOwn.includes(type));
        const bare = new RegExp(
            String.raw`(?:addEventListener|removeEventListener|new (?:Custom)?Event)\(\s*"(${ours.join("|")})"`,
        );
        expect(code.filter(({ text }) => bare.test(text)).map(({ file }) => file)).toEqual([]);
    });

    it("include the events docs/embedding.md promises a page, by the names it gives", () => {
        const library = readFileSync(path.join(RepoRoot, "docs/embedding.md"), "utf8").split("### Library")[1];
        const promised = [...library.match(/Events:([^.]*)\./)[1].matchAll(/`(\w+)`/g)].map(([, name]) => name);
        const events = [
            NoticeEvent,
            MachineErrorEvent,
            LoadFailureEvent,
            AudioStateEvent,
            LightsEvent,
            ResetEvent,
            MicrophoneEvent,
        ];
        expect(events.map(({ type }) => type)).toEqual(promised);
    });
});
