// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccessibilitySwitches } from "../../src/web/accessibility-switches.js";
import { RunMode } from "../../src/web/emulation-loop.js";
import { KeyboardSetup } from "../../src/web/keyboard-setup.js";
import { PageKeepsKeys, PageKeepsShortcuts } from "../../src/web/machine-options.js";
import { domFromIndexHtml, showFromIndexHtml, stubLoop, teardownDom } from "./helpers.js";
import { fakeKeyboardProcessor } from "../helpers/fake-keyboard-processor.js";
import { keyCodes } from "../../src/keymap.js";

const keyEvent = (type, code, { alt = false, ctrl = false, shift = false, repeat = false, key = "" } = {}) =>
    new KeyboardEvent(type, { code, key, altKey: alt, ctrlKey: ctrl, shiftKey: shift, repeat, cancelable: true });

const pasteEvent = (text) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
    return event;
};

const shortcutsOf = (runs) => Object.entries(runs).map(([key, run]) => ({ key, run }));

describe("KeyboardSetup", () => {
    let actions;
    let accessibilitySwitches;
    let processor;
    let ran;
    let loop;
    let setup;

    beforeEach(() => {
        document.body.innerHTML = "";
        actions = { paste: vi.fn(), onAnyKeyDown: vi.fn() };
        ran = Object.fromEntries(["T", "M", "C"].map((key) => [key, vi.fn()]));
        accessibilitySwitches = new AccessibilitySwitches();
        processor = fakeKeyboardProcessor();
        loop = stubLoop();
        domFromIndexHtml("ime-reset");
        setup = new KeyboardSetup({
            actions,
            accessibilitySwitches,
            processor,
            loop,
            shortcuts: shortcutsOf(ran),
            keyLayout: "physical",
            target: document,
            keepKeys: PageKeepsKeys,
            keepShortcuts: PageKeepsShortcuts,
            imeResetField: document.getElementById("ime-reset"),
            onNotice: () => {},
        });
    });

    afterEach(() => {
        setup.dispose();
        teardownDom();
    });

    const listenOn = (target, options) => {
        setup.dispose();
        processor.sysvia.clearKeys.mockClear();
        setup = new KeyboardSetup({
            actions,
            accessibilitySwitches,
            processor,
            loop,
            shortcuts: shortcutsOf(ran),
            target,
            onNotice: () => {},
            ...options,
        });
        return setup;
    };

    it("hears keys and pastes only on its target, and none once disposed", () => {
        const machine = document.body.appendChild(document.createElement("div"));
        const inside = machine.appendChild(document.createElement("button"));
        const outside = document.body.appendChild(document.createElement("button"));
        const onMachine = listenOn(machine);
        const bubbling = (type, init) => new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
        const heard = () => ({
            down: processor.sysvia.keyDown.mock.calls.length,
            up: processor.sysvia.keyUp.mock.calls.length,
            paste: actions.paste.mock.calls.length,
        });
        const useEverything = (from) => {
            from.dispatchEvent(bubbling("keydown", { code: keyCodes.A }));
            from.dispatchEvent(pasteEvent("*CAT"));
        };

        useEverything(outside);
        expect(heard()).toEqual({ down: 0, up: 0, paste: 0 });
        useEverything(inside);
        outside.dispatchEvent(bubbling("keyup", { code: keyCodes.A }));
        expect(heard()).toEqual({ down: 1, up: 0, paste: 1 });
        inside.dispatchEvent(bubbling("keyup", { code: keyCodes.A }));
        expect(heard()).toEqual({ down: 1, up: 1, paste: 1 });

        onMachine.dispose();
        useEverything(inside);
        expect(heard()).toEqual({ down: 1, up: 1, paste: 1 });
    });

    it("lets go of every key when focus leaves an element it listens on, not as focus moves within it", () => {
        const machine = document.body.appendChild(document.createElement("div"));
        const inside = machine.appendChild(document.createElement("button"));
        const alsoInside = machine.appendChild(document.createElement("button"));
        const outside = document.body.appendChild(document.createElement("button"));
        listenOn(machine);

        inside.focus();
        alsoInside.focus();
        expect(processor.sysvia.clearKeys).not.toHaveBeenCalled();
        outside.focus();
        expect(processor.sysvia.clearKeys).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["inside", (machine) => machine],
        ["outside", () => document.body],
    ])("keeps every key held through a dead key's input method reset, with the field %s the element", (_, parent) => {
        const machine = document.body.appendChild(document.createElement("div"));
        const inside = machine.appendChild(document.createElement("button"));
        const field = parent(machine).appendChild(document.createElement("textarea"));
        listenOn(machine, { imeResetField: field });

        inside.focus();
        inside.dispatchEvent(
            new KeyboardEvent("keydown", { code: keyCodes.APOSTROPHE, key: "Dead", shift: true, bubbles: true }),
        );

        expect(processor.sysvia.keyDown).toHaveBeenCalledTimes(1);
        expect(processor.sysvia.clearKeys).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(inside);
    });

    it("types nothing more of a paste once disposed", () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const input = { keyDown: vi.fn(), keyUp: vi.fn(), keyRaw: vi.fn(), setReset: vi.fn(), clearKeys: vi.fn() };
        setup.keyboard.setInput(input);
        loop.mode = RunMode.paused;
        setup.keyboard.sendRawKeyboard([processor.model.keys.A], false);

        setup.dispose();
        loop.mode = RunMode.running;
        vi.runAllTimers();

        expect(input.keyRaw).not.toHaveBeenCalled();
    });

    it("leaves the document's keys held as focus moves about the page, which lets go of them on window blur", () => {
        const button = document.body.appendChild(document.createElement("button"));
        button.focus();
        button.blur();
        expect(processor.sysvia.clearKeys).not.toHaveBeenCalled();
    });

    describe("the accessibility switches", () => {
        it("clears a bit while its switch is held", () => {
            document.dispatchEvent(keyEvent("keydown", keyCodes.K1, { alt: true }));
            expect(accessibilitySwitches.userPort.read()).toBe(0xfe);
            document.dispatchEvent(keyEvent("keyup", keyCodes.K1, { alt: true }));
            expect(accessibilitySwitches.userPort.read()).toBe(0xff);

            document.dispatchEvent(keyEvent("keydown", keyCodes.K8, { alt: true }));
            expect(accessibilitySwitches.userPort.read()).toBe(0x7f);
        });

        it("lets go of a switch when Alt is released before the digit", () => {
            document.dispatchEvent(keyEvent("keydown", keyCodes.K1, { alt: true }));
            expect(accessibilitySwitches.userPort.read()).toBe(0xfe);

            document.dispatchEvent(keyEvent("keyup", keyCodes.ALT_LEFT));
            document.dispatchEvent(keyEvent("keyup", keyCodes.K1));

            expect(accessibilitySwitches.userPort.read()).toBe(0xff);
        });

        it("leaves the function keys to the machine, so Alt-F4 is not a switch", () => {
            document.dispatchEvent(keyEvent("keydown", keyCodes.F4, { alt: true }));
            expect(accessibilitySwitches.userPort.read()).toBe(0xff);
        });
    });

    describe("the shortcuts", () => {
        it.each([
            ["Alt-T", keyCodes.T, {}, "T", [[false]]],
            ["Alt-Shift-M", keyCodes.M, { shift: true }, "M", [[true]]],
        ])(
            "%s runs its shortcut on the way down only, keeping the key from the machine",
            (_, code, modifiers, key, calls) => {
                document.dispatchEvent(keyEvent("keydown", code, { alt: true, ...modifiers }));
                document.dispatchEvent(keyEvent("keyup", code, { alt: true, ...modifiers }));
                expect(ran[key].mock.calls).toEqual(calls);
                expect(processor.sysvia.keyDown).not.toHaveBeenCalled();
            },
        );

        it("does nothing without the modifier", () => {
            document.dispatchEvent(keyEvent("keydown", keyCodes.T));
            expect(ran.T).not.toHaveBeenCalled();
            expect(processor.sysvia.keyDown).toHaveBeenCalled();
        });

        it("leaves Alt and a letter to the machine when it has no shortcut on it", () => {
            listenOn(document, { shortcuts: undefined });
            document.dispatchEvent(keyEvent("keydown", keyCodes.T, { alt: true }));
            expect(processor.sysvia.keyDown).toHaveBeenCalled();
        });

        it("refuses a shortcut on a key it does not know", () => {
            expect(() => listenOn(document, { shortcuts: [{ key: "Sideways", run() {} }] })).toThrow(
                "Unknown shortcut key: Sideways",
            );
        });

        it("tells the page about every key on the way down", () => {
            document.dispatchEvent(keyEvent("keydown", keyCodes.A));
            expect(actions.onAnyKeyDown).toHaveBeenCalledTimes(1);
        });
    });

    describe("pasting", () => {
        beforeEach(() => domFromIndexHtml("paste-form"));

        const focusedInput = (type) => {
            const input = document.body.appendChild(document.createElement("input"));
            input.type = type;
            input.focus();
            return input;
        };

        it.each([
            ["the page at large", true, () => document.body],
            [
                "the paste box, which the site's page actions type from",
                false,
                () => document.getElementById("paste-text"),
            ],
            ["a control that takes no typing", true, () => focusedInput("checkbox")],
            ["any other field being typed into", false, () => focusedInput("text")],
        ])("from %s goes to the machine: %s", (_, reaches, target) => {
            const from = target();
            from.focus();
            from.dispatchEvent(pasteEvent("*CAT"));
            expect(actions.paste.mock.calls).toEqual(reaches ? [["*CAT"]] : []);
        });

        it("ignores a paste event that carries no clipboard", () => {
            document.body.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true }));
            expect(actions.paste).not.toHaveBeenCalled();
        });
    });

    it("passes focus through a text field and back on a dead key", () => {
        const button = document.createElement("button");
        document.body.append(button);
        button.focus();
        const trail = [];
        const recordFocus = (evt) => trail.push(evt.target.tagName);
        document.body.addEventListener("focusin", recordFocus);

        document.dispatchEvent(keyEvent("keydown", keyCodes.APOSTROPHE, { key: "Dead", shift: true }));
        document.body.removeEventListener("focusin", recordFocus);

        expect(trail.slice(0, 2)).toEqual(["TEXTAREA", "BUTTON"]);
        expect(document.activeElement).toBe(button);
        expect(processor.sysvia.keyDown).toHaveBeenCalledWith(keyCodes.APOSTROPHE, true);
    });

    it.each([
        ["the canvas", {}, true],
        ["a text field", {}, false],
        ["a button matching keepKeys", { keepKeys: ".mine" }, false],
        ["the body", {}, true],
    ])("by default, with focus on %s and options %o, the machine gets the key: %s", (focused, options, reaches) => {
        listenOn(document, options);
        const places = {
            "the canvas": () => Object.assign(document.createElement("canvas"), { tabIndex: 0 }),
            "a text field": () => document.createElement("input"),
            "a button matching keepKeys": () => Object.assign(document.createElement("button"), { className: "mine" }),
        };
        const place = places[focused] ? document.body.appendChild(places[focused]()) : document.body;
        place.focus();
        document.dispatchEvent(keyEvent("keydown", keyCodes.A));
        expect(processor.sysvia.keyDown).toHaveBeenCalledTimes(reaches ? 1 : 0);
    });

    it.each([
        ["a text field", false],
        ["the body", true],
    ])("by default, with focus on %s, runs Alt and a shortcut's key: %s", (focused, runs) => {
        listenOn(document, {});
        const place =
            focused === "the body" ? document.body : document.body.appendChild(document.createElement("input"));
        place.focus();
        document.dispatchEvent(keyEvent("keydown", keyCodes.C, { alt: true }));
        expect(ran.C).toHaveBeenCalledTimes(runs ? 1 : 0);
    });

    describe("where keys go", () => {
        it("reach the machine from the page at large, but not from the media window", () => {
            showFromIndexHtml("media-panel");
            document.dispatchEvent(keyEvent("keydown", keyCodes.A));
            expect(processor.sysvia.keyDown).toHaveBeenCalledTimes(1);
            document.getElementById("media-close").focus();
            document.dispatchEvent(keyEvent("keydown", keyCodes.A));
            expect(processor.sysvia.keyDown).toHaveBeenCalledTimes(1);
        });

        it("reach the page from the watch panel's add box, and the machine from the rest of the panel", () => {
            showFromIndexHtml("watch-panel");
            document.getElementById("watch-add").focus();
            document.dispatchEvent(keyEvent("keydown", keyCodes.A));
            expect(processor.sysvia.keyDown).not.toHaveBeenCalled();
            document.getElementById("watch-close").focus();
            document.dispatchEvent(keyEvent("keydown", keyCodes.A));
            expect(processor.sysvia.keyDown).toHaveBeenCalledTimes(1);
        });

        it("aims the media window from inside it, where the search box has focus", () => {
            showFromIndexHtml("media-panel");
            document.getElementById("media-search").focus();

            document.dispatchEvent(keyEvent("keydown", keyCodes.M, { alt: true, shift: true }));
            document.dispatchEvent(keyEvent("keydown", keyCodes.C, { alt: true }));

            expect(ran.M).toHaveBeenCalledWith(true);
            expect(ran.C).toHaveBeenCalledWith(false);
            expect(processor.sysvia.keyDown).not.toHaveBeenCalled();
        });

        it("leaves the paste box every key, where Alt and a letter types an accented one on a Mac", () => {
            domFromIndexHtml("paste-form");
            document.getElementById("paste-text").focus();

            document.dispatchEvent(keyEvent("keydown", keyCodes.C, { alt: true }));

            expect(ran.C).not.toHaveBeenCalled();
        });

        it("keeps a held shortcut's repeats out of the media window it just opened", () => {
            showFromIndexHtml("media-panel");
            document.getElementById("media-search").focus();
            document.dispatchEvent(keyEvent("keydown", keyCodes.M, { alt: true, shift: true }));

            const repeat = keyEvent("keydown", keyCodes.M, { alt: true, shift: true, repeat: true });
            document.dispatchEvent(repeat);

            expect(repeat.defaultPrevented).toBe(true);
        });

        it("lets go of an accessibility switch held while focus moved into the window", () => {
            showFromIndexHtml("media-panel");
            document.dispatchEvent(keyEvent("keydown", keyCodes.K1, { alt: true }));
            expect(accessibilitySwitches.userPort.read()).toBe(0xfe);

            document.getElementById("media-search").focus();
            document.dispatchEvent(keyEvent("keyup", keyCodes.K1, { alt: true }));

            expect(accessibilitySwitches.userPort.read()).toBe(0xff);
        });

        it("releases a key that was held while Alt-Shift-M moved focus into the window", () => {
            showFromIndexHtml("media-panel");
            document.dispatchEvent(keyEvent("keydown", keyCodes.SHIFT_LEFT, { shift: true }));
            document.dispatchEvent(keyEvent("keydown", keyCodes.M, { alt: true, shift: true }));
            document.getElementById("media-search").focus();
            document.dispatchEvent(keyEvent("keyup", keyCodes.M, { alt: true, shift: true }));
            document.dispatchEvent(keyEvent("keyup", keyCodes.SHIFT_LEFT));
            expect(processor.sysvia.keyUp).toHaveBeenCalledWith(keyCodes.SHIFT_LEFT);
            expect(processor.sysvia.keyUp).not.toHaveBeenCalledWith(keyCodes.M);
        });
    });
});
