// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MachineSession } from "../../src/machine-session.js";
import { findModel } from "../../src/models.js";
import { snapshotFromFile, snapshotToFile } from "../../src/snapshot.js";
import { built, stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { teardownDom } from "../unit/helpers.js";

const FramesRun = 100;

describe("MachineSession save files in the page", () => {
    beforeEach(() => {
        vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
        stubCanvasContexts();
    });

    afterEach(teardownDom);

    it.each([
        ["B-DFS1.2", false],
        ["Master", true],
        ["MasterCompact", false],
        ["Atom", false],
    ])(
        "a %s's file (co-processor %s) restores in the page's machine, and the page's file in Node",
        async (name, tube) => {
            const session = new MachineSession(name, { tube });
            await session.initialise();
            await session.runFrames(FramesRun);
            const fromNode = await session.saveSnapshotFile();
            const savedState = (await snapshotFromFile(fromNode)).state;

            const { beeb, dispose } = built({ model: findModel(name), fittings: { tube }, sound: { muted: true } });
            try {
                await beeb.initialise();
                await beeb.loadSnapshot(await snapshotFromFile(fromNode));
                const fromPage = await snapshotToFile(beeb.saveSnapshot());
                expect((await snapshotFromFile(fromPage)).state).toEqual(savedState);

                await session.runFrames(FramesRun);
                await session.loadSnapshotFile(fromPage);
                expect(session.saveSnapshot().state).toEqual(savedState);
            } finally {
                dispose();
                session.destroy();
            }
        },
    );
});
