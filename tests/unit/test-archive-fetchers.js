// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { MachineSession } from "../../src/machine-session.js";
import { StairwayToHell } from "../../src/sth.js";
import { BbcDiscArchive } from "../../src/bbcdiscs.js";
import { BitshiftersArchive } from "../../src/bitshifters.js";
import { built, stubCanvasContexts } from "../helpers/built-machine.js";
import { teardownDom } from "./helpers.js";

const References = [
    ["disc", "sth:Acornsoft/Elite.zip", StairwayToHell, "Acornsoft/Elite.zip"],
    ["tape", "sth:AnF/ChuckieEgg.zip", StairwayToHell, "AnF/ChuckieEgg.zip"],
    ["disc", "hfe:Games/ELITE.hfe", BbcDiscArchive, "Games/ELITE.hfe"],
    ["disc", "bitshifters:bs-paradroid.ssd", BitshiftersArchive, "bs-paradroid.ssd"],
];

describe("the public archives' fetchers", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        teardownDom();
    });

    const machines = {
        "a built machine": () => {
            stubCanvasContexts();
            const machine = built();
            return { resolver: machine.media.resolver, dispose: machine.dispose };
        },
        "a MachineSession": () => ({ resolver: new MachineSession("B-DFS1.2").mediaResolver(), dispose() {} }),
    };

    it.each(Object.keys(machines).flatMap((who) => References.map((reference) => [who, ...reference])))(
        "%s loads a %s from %s through its archive",
        async (who, kind, ref, Archive, path) => {
            const fetched = vi.spyOn(Archive.prototype, "fetch").mockRejectedValue(new Error("Fetched"));
            const { resolver, dispose } = machines[who]();
            await expect(resolver.resolve(kind, ref)).rejects.toThrow("Fetched");
            expect(fetched).toHaveBeenCalledWith(path);
            dispose();
        },
    );

    it("are left out of a machine built without archives", async () => {
        stubCanvasContexts();
        const machine = built({ archives: false });
        await expect(machine.media.resolver.resolve("disc", "bitshifters:bs-paradroid.ssd")).rejects.toThrow(
            "No bitshifters archive is available here",
        );
        machine.dispose();
    });
});
