// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FrontPanel } from "../../src/web/front-panel.js";
import { FirstOutputEvent, Printer, PrinterOutputEvent } from "../../src/printer.js";
import { TickEvent } from "../../src/web/emulation-loop.js";
import { fittedLights, Light, LightsEvent } from "../../src/web/lights.js";
import { domFromIndexHtml, sentEvents, teardownDom, toasts } from "./helpers.js";

describe("FrontPanel", () => {
    let loop;
    let operations;

    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        domFromIndexHtml("leds");
        loop = Object.assign(new EventTarget(), { isSpeedy: () => false, takeVirtualMhz: () => null });
    });

    afterEach(teardownDom);

    const Bbc = { isAtom: false, hasDiscDrives: true };
    const Atom = { isAtom: true, hasDiscDrives: false };
    const AtomDos = { isAtom: true, hasDiscDrives: true };
    const make = (model = Bbc, printer = new Printer(), lights = new Set()) => {
        operations = Object.assign(new EventTarget(), {
            fittedLights: fittedLights(model, { econet: null }),
            lights,
        });
        return new FrontPanel({ model, printer, loop, operations });
    };
    const light = (...lit) => operations.dispatchEvent(new LightsEvent(new Set(lit)));
    const lit = (id) => document.getElementById(id).classList.contains("on");

    describe("the lights", () => {
        it("follow the machine", () => {
            make();
            light(Light.capsLock, Light.drive1);
            expect(["capslight", "drive1", "shiftlight"].map(lit)).toEqual([true, true, false]);
            light(Light.drive1);
            expect(["capslight", "drive1", "shiftlight"].map(lit)).toEqual([false, true, false]);
        });

        it("start as the machine's are", () => {
            make(Bbc, new Printer(), new Set([Light.shiftLock]));
            expect(["capslight", "shiftlight"].map(lit)).toEqual([false, true]);
        });

        it("only touch the DOM of a light that changed", () => {
            make();
            light(Light.capsLock);
            const toggled = vi.spyOn(document.getElementById("capslight").classList, "toggle");
            light(Light.capsLock, Light.drive0);
            expect(toggled).not.toHaveBeenCalled();
        });

        it("show only the cassette motor on an Atom", () => {
            make(Atom);
            light(Light.cassette, Light.capsLock);
            expect(["motorlight", "capslight"].map(lit)).toEqual([true, false]);
        });
    });

    describe("the speed readout", () => {
        const tick = () => loop.dispatchEvent(new TickEvent());
        const speedIconsShown = () =>
            ["speed-normal", "speed-turbo"].filter((id) => !document.getElementById(id).hidden);

        it("shows normal speed, turbo while the loop runs speedy, and normal again after", () => {
            make();
            for (const speedy of [false, true, false]) {
                loop.isSpeedy = () => speedy;
                tick();
                expect(speedIconsShown()).toEqual([speedy ? "speed-turbo" : "speed-normal"]);
            }
        });

        it("shows the emulated speed every few seconds, once there is one", () => {
            vi.useFakeTimers({ toFake: ["performance"] });
            const shown = () => document.querySelector("#leds .virtualMHz").textContent;
            make();
            vi.advanceTimersByTime(4000);
            tick();
            expect(shown()).toBe("");
            loop.takeVirtualMhz = () => 2.04;
            tick();
            expect(shown()).toBe("");
            vi.advanceTimersByTime(4000);
            tick();
            expect(shown()).toBe("2.0");
        });
    });

    describe("what each machine shows", () => {
        const shown = (id) => document.getElementById(id).closest(".slot-readout, .cell").style.display !== "none";

        it.each([
            ["a BBC", Bbc, true, true],
            ["an Atom", Atom, false, false],
            ["an Atom with DOS", AtomDos, false, true],
        ])(
            "shows %s the keyboard lights if it is a BBC, and drive lights that work if it has drives",
            (_, model, keyboard, drives) => {
                make(model);
                light(Light.drive0);
                expect([shown("capslight"), shown("drive0"), shown("drive1"), lit("drive0")]).toEqual([
                    keyboard,
                    drives,
                    drives,
                    drives,
                ]);
                expect([shown("motorlight"), shown("speed-turbo")]).toEqual([true, true]);
            },
        );
    });

    describe("the printer window", () => {
        it("says how to open it the first time anything prints", () => {
            const printer = new Printer();
            make(Bbc, printer);
            printer.dispatchEvent(new FirstOutputEvent());
            expect(toasts()).toEqual([expect.stringContaining("Press Alt-B to open")]);
        });

        it("names the shortcut as a Mac's keyboard prints it, on a Mac", async () => {
            vi.spyOn(Navigator.prototype, "platform", "get").mockReturnValue("MacIntel");
            vi.spyOn(window, "open").mockReturnValue(null);
            vi.resetModules();
            const { FrontPanel: MacFrontPanel } = await import("../../src/web/front-panel.js");
            const printer = new Printer();
            const panel = new MacFrontPanel({
                model: { isAtom: false },
                printer,
                loop,
                operations: Object.assign(new EventTarget(), { fittedLights: [], lights: new Set() }),
            });
            printer.dispatchEvent(new FirstOutputEvent());
            panel.checkPrinterWindow();
            expect(toasts()).toEqual([
                expect.stringContaining("Press ⌥B to open"),
                expect.stringContaining("then press ⌥B again."),
            ]);
        });

        it("says when the pop-up was blocked", () => {
            vi.spyOn(window, "open").mockReturnValue(null);
            make().checkPrinterWindow();
            expect(toasts()).toEqual([
                expect.stringContaining("blocked. Allow pop-up windows for this site, then press Alt-B again."),
            ]);
        });

        it("quietly keeps output until a window is open", () => {
            const panel = make();
            expect(() => panel.printChar("A")).not.toThrow();
        });

        it("seeds a new window with what has printed so far", () => {
            const fakeArea = { value: "" };
            const fakeWindow = {
                closed: false,
                document: { write: vi.fn(), getElementById: () => fakeArea },
            };
            vi.spyOn(window, "open").mockReturnValue(fakeWindow);
            const printer = Object.assign(new EventTarget(), { text: "so far" });
            const panel = make(Bbc, printer);
            panel.checkPrinterWindow();
            expect(fakeArea.value).toBe("so far");
            printer.dispatchEvent(new PrinterOutputEvent("!"));
            expect(fakeArea.value).toBe("so far!");
            // A second check leaves the open window alone.
            panel.checkPrinterWindow();
            expect(window.open).toHaveBeenCalledTimes(1);
        });

        it("notes the printer opening only when a window opens", () => {
            const sent = sentEvents();
            vi.spyOn(window, "open").mockReturnValueOnce(null);
            const panel = make(Bbc, Object.assign(new EventTarget(), { text: "" }));
            panel.checkPrinterWindow();
            window.open.mockReturnValueOnce({
                closed: false,
                document: { write: vi.fn(), getElementById: () => ({ value: "" }) },
            });
            panel.checkPrinterWindow();
            expect(sent("feature_used")).toEqual([{ feature: "printer", action: "open" }]);
        });
    });
});
