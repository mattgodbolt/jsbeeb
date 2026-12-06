import { describe, it, expect } from "vitest";
import { allModels } from "../../src/models.js";
import { Autoboot } from "../../src/web/autoboot.js";
import { TestMachine } from "../../src/test-machine.js";

// The MOS offers each sideways ROM its service calls at &8003 with the reason in A; reason 3 is auto-boot, with Y
// zero when the MOS wants the filing system to boot.
const ServiceEntry = 0x8003;
const ServiceAutoboot = 3;
const SecondsToWait = 3;

describe("the page's autoboot", () => {
    const discBootingModels = allModels
        .filter(
            ({ synonyms, hasDiscDrives, isAtom, takesServiceRoms }) =>
                synonyms.length > 0 && hasDiscDrives && !isAtom && takesServiceRoms,
        )
        .map((model) => model.name);

    it.each(discBootingModels)("holds SHIFT past the %s's power-on boot check", async (modelName) => {
        const machine = new TestMachine(modelName);
        await machine.initialise();
        const { processor } = machine;
        let bootFlag;
        const hook = processor.debugInstruction.add((pc) => {
            if (pc !== ServiceEntry || processor.a !== ServiceAutoboot || bootFlag !== undefined) return false;
            bootFlag = processor.y;
            return true;
        });
        processor.reset(true);
        new Autoboot({
            model: machine.model,
            processor,
            sendKeys: (keys, check) => machine.typist.type(keys, check),
        }).boot();
        await machine.runFor(SecondsToWait * processor.peripheralCyclesPerSecond);
        hook.remove();

        expect(bootFlag).toBe(0);
    });
});
