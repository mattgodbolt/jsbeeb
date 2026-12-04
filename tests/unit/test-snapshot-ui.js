// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SnapshotUI, isSnapshotFile } from "../../src/web/snapshot-ui.js";
import { MachineOperations } from "../../src/web/machine-operations.js";
import { Modals } from "../../src/web/modals.js";
import { gzipCodec } from "../../src/archive.js";
import { domFromIndexHtml, fakeUrlState, sentEvents, stubNavigation, teardownDom } from "./helpers.js";

describe("isSnapshotFile", () => {
    it.each([
        ["state.snp", true],
        ["state.json", true],
        ["state.json.gz", true],
        ["elite.ssd", false],
        ["tape.uef", false, new Uint8Array([1, 2, 3]).buffer],
    ])("judges %s a state: %s", (name, isState, bytes) => {
        expect(isSnapshotFile(name, bytes)).toBe(isState);
    });
});

describe("SnapshotUI", () => {
    let deps;
    let resume;

    beforeEach(() => {
        resume = vi.fn();
        domFromIndexHtml("save-state", "load-state");
        deps = {
            processor: {
                hasTube: false,
                execute: vi.fn(),
                debugInstruction: { stopped: false },
            },
            model: { name: "B-DFS1.2", hasDiscDrives: true },
            video: { paint: vi.fn() },
            media: {
                slots: { restored: vi.fn() },
            },
            urlState: { params: {}, urlWith: vi.fn() },
            modals: { showError: vi.fn() },
            loop: Object.assign(new EventTarget(), {
                hold: vi.fn(() => resume),
                stop: vi.fn(),
                replacingState: vi.fn(),
            }),
        };
    });

    afterEach(teardownDom);

    const make = () => new SnapshotUI({ ...deps, operations: new MachineOperations(deps) });
    const unreadable = new Uint8Array([0x00, 0x01, 0x02]).buffer;
    const snapshotJson = (snapshot) =>
        JSON.stringify({
            format: "jsbeeb-snapshot",
            version: 3,
            model: "B-DFS1.2",
            coProcessor: false,
            state: {},
            ...snapshot,
        });
    const snapshotBuffer = (snapshot) => new TextEncoder().encode(snapshotJson(snapshot)).buffer;

    it("notes saving and loading a state as the State menu's", async () => {
        const sent = sentEvents();
        vi.spyOn(console, "error").mockImplementation(() => {});
        const menu = document.createElement("ul");
        menu.dataset.feature = "state";
        menu.append(document.getElementById("save-state"));
        document.body.append(menu);
        const ui = make();
        deps.processor.snapshotState = vi.fn(() => {
            throw new Error("not this time");
        });
        await ui.saveState();
        await ui.loadStateFromFile(null, unreadable);
        expect(sent("feature_used")).toEqual([
            { feature: "state", action: "save" },
            { feature: "state", action: "load" },
        ]);
    });

    describe("loading a state", () => {
        it.each([
            [
                "another model",
                "?disc1=elite.ssd&autoboot",
                { model: "Master" },
                "https://bbc.example/?disc1=elite.ssd&model=Master",
            ],
            ["a co-processor it lacks", "", { coProcessor: true }, "https://bbc.example/?model=B-DFS1.2&coProcessor"],
            ["another model, saved gzipped", "", { model: "Master" }, "https://bbc.example/?model=Master", true],
        ])(
            "stashes a state for %s and reloads as that machine, without the page's own boot",
            async (_, search, snapshot, reloadedAs, gzipped) => {
                deps.urlState = stubNavigation(fakeUrlState(search));
                const buffer = gzipped
                    ? (await gzipCodec.compress(snapshotJson(snapshot))).buffer
                    : snapshotBuffer(snapshot);
                await make().loadStateFromFile(null, buffer);
                expect(deps.urlState.navigatedTo).toBe(reloadedAs);
                expect(window.location.hash).toBe("#navigated");
                expect(JSON.parse(sessionStorage.getItem("jsbeeb-pending-state"))).toMatchObject(snapshot);
                expect(deps.video.paint).not.toHaveBeenCalled();
                expect(resume).toHaveBeenCalledTimes(1);
            },
        );

        it("restores a matching state in place and repaints", async () => {
            deps.processor.restoreState = vi.fn();
            await make().loadStateFromFile(null, snapshotBuffer());
            expect(deps.processor.restoreState).toHaveBeenCalledWith({});
            expect(deps.loop.replacingState).toHaveBeenCalled();
            expect(deps.video.paint).toHaveBeenCalledTimes(1);
            expect(deps.modals.showError).not.toHaveBeenCalled();
            expect(sessionStorage.getItem("jsbeeb-pending-state")).toBeNull();
            expect(deps.loop.stop).not.toHaveBeenCalled();
            expect(resume).toHaveBeenCalledTimes(deps.loop.hold.mock.calls.length);
        });

        it("stops in the debugger at a state saved where a breakpoint stopped it", async () => {
            deps.processor.restoreState = () => {
                deps.processor.debugInstruction.stopped = true;
            };
            await make().loadStateFromFile(null, snapshotBuffer());
            expect(deps.loop.stop).toHaveBeenCalledWith(true);
            expect(deps.video.paint).toHaveBeenCalledTimes(1);
            expect(resume).toHaveBeenCalledTimes(deps.loop.hold.mock.calls.length);
        });
    });

    describe("failure with the real error dialog", () => {
        it.each([
            [
                "save",
                "saving state",
                (ui) => {
                    deps.processor.snapshotState = () => {
                        throw new Error("saving went wrong");
                    };
                    return ui.saveState();
                },
            ],
            ["load", "loading state", (ui) => ui.loadStateFromFile(null, unreadable)],
        ])("keeps the emulator paused while the %s error shows, resuming on close", async (_, doing, fail) => {
            domFromIndexHtml("error-dialog", "are-you-sure");
            vi.useFakeTimers();
            const loop = Object.assign(new EventTarget(), {
                holds: 0,
                replacingState() {},
                isRunning() {
                    return this.holds === 0;
                },
                hold() {
                    this.holds++;
                    let held = true;
                    return () => {
                        if (held) this.holds--;
                        held = false;
                    };
                },
            });
            const modals = new Modals({ loop });
            Object.assign(deps, { loop, modals });
            await fail(make());
            expect(loop.isRunning()).toBe(false);
            await vi.runAllTimersAsync();
            expect(document.querySelector(".modal.show")).not.toBeNull();
            expect(document.querySelector("#error-dialog .context").textContent).toBe(doing);
            expect(loop.isRunning()).toBe(false);
            modals.hide("error-dialog");
            await vi.runAllTimersAsync();
            expect(document.querySelector(".modal.show")).toBeNull();
            expect(loop.isRunning()).toBe(true);
        });
    });

    describe("the pending state", () => {
        it("is quiet when there is nothing pending", async () => {
            await make().restorePendingState();
            expect(deps.modals.showError).not.toHaveBeenCalled();
            expect(deps.processor.execute).not.toHaveBeenCalled();
        });

        it("picks up a stashed state, settles the machine, and forgets the stash", async () => {
            deps.processor.restoreState = vi.fn();
            sessionStorage.setItem("jsbeeb-pending-state", snapshotJson({ state: { stashed: true } }));
            await make().restorePendingState();
            expect(deps.processor.restoreState).toHaveBeenCalledWith({ stashed: true });
            expect(deps.processor.execute).toHaveBeenCalledWith(40000);
            expect(deps.modals.showError).not.toHaveBeenCalled();
            expect(sessionStorage.getItem("jsbeeb-pending-state")).toBeNull();
        });

        it("stops a stashed state saved at a breakpoint in the debugger, without settling the machine", async () => {
            deps.processor.restoreState = () => {
                deps.processor.debugInstruction.stopped = true;
            };
            sessionStorage.setItem("jsbeeb-pending-state", snapshotJson());
            await make().restorePendingState();
            expect(deps.loop.stop).toHaveBeenCalledWith(true);
            expect(deps.processor.execute).not.toHaveBeenCalled();
        });

        it("consumes a stashed state even when it cannot be restored", async () => {
            sessionStorage.setItem("jsbeeb-pending-state", "not json at all");
            await make().restorePendingState();
            expect(deps.modals.showError).toHaveBeenCalledWith("restoring saved state", expect.anything());
            expect(sessionStorage.getItem("jsbeeb-pending-state")).toBeNull();
        });
    });
});
