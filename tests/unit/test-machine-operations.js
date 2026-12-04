// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResetEvent } from "../../src/web/machine-operations.js";
import { TickEvent } from "../../src/web/emulation-loop.js";
import { Light, LightsEvent } from "../../src/web/lights.js";
import { ReplayHistory } from "../../src/replay.js";
import { built, stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { teardownDom } from "./helpers.js";

const SysViaPortB = 0xfe40;
const SysViaDdrB = 0xfe42;
const CapsLockLatch = 6;
const ShiftLockLatch = 7;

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

    describe("lights", () => {
        it("says which are on each time that changes, and only then", () => {
            const { operations, loop, processor } = parts;
            const said = [];
            operations.addEventListener(LightsEvent.type, ({ lit }) => said.push([...lit]));
            const tick = () => loop.dispatchEvent(new TickEvent());
            const latch = (bit, value) => processor.writemem(SysViaPortB, bit | (value << 3));
            processor.writemem(SysViaDdrB, 0xff);
            latch(ShiftLockLatch, 1);

            for (const capsOff of [1, 1, 0, 0, 1]) {
                latch(CapsLockLatch, capsOff);
                tick();
            }

            expect(said).toEqual([[Light.capsLock], []]);
            expect(operations.lights).toEqual(new Set());
        });
    });
});
