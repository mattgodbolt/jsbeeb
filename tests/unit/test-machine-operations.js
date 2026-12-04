// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResetEvent } from "../../src/web/machine-operations.js";
import { ReplayHistory } from "../../src/replay.js";
import { built, stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { teardownDom } from "./helpers.js";

describe("MachineOperations", () => {
    let parts;

    beforeEach(async () => {
        vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
        stubCanvasContexts();
        stubWebAudio();
        parts = built();
        await parts.machine.start({ media: parts.media, autoBoot: parts.autoBoot });
    });

    afterEach(() => {
        parts.dispose();
        return teardownDom();
    });

    describe("reset", () => {
        it.each([
            [false, ["reset"]],
            [true, []],
        ])("hard %s logs %j for a replay, and says so", (hard, logged) => {
            const { operations, processor } = parts;
            const history = new ReplayHistory(processor);
            const said = [];
            operations.addEventListener(ResetEvent.type, (event) => said.push(event.hard));
            const reset = vi.spyOn(processor, "reset");

            operations.reset(hard);

            expect(reset.mock.calls).toEqual([[hard]]);
            expect(history.log.inputs.map(({ input }) => input.kind)).toEqual(logged);
            expect(said).toEqual([hard]);
        });
    });
});
