// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { helpRows, keyLine, PanelKeys, PauseKeys } from "../../src/web/panel-keys.js";
import { MenuGroup, PanelArrangement } from "../../src/web/floating-panel.js";
import { MemoryKeys, ToolbarKeys } from "../../src/web/debug.js";
import { DisassemblyKeys } from "../../src/web/disassembly-view.js";
import { RunMode } from "../../src/web/emulation-loop.js";
import { bareFloatingPanel, domFromIndexHtml, showFromIndexHtml, stubLoop, teardownDom } from "./helpers.js";

const Tables = { ToolbarKeys, DisassemblyKeys, MemoryKeys, PauseKeys };

describe("PanelKeys", () => {
    let arrangement;
    let keys;

    const panel = (id) => bareFloatingPanel(arrangement, id, id, MenuGroup.cpu);
    const owner = (floating, table) => {
        const actions = Object.fromEntries(table.filter((row) => row.run).map((row) => [row.run, vi.fn()]));
        keys.register({ table, actions, isLive: () => floating?.isOpen ?? true, panel: floating });
        return actions;
    };

    beforeEach(() => {
        arrangement = new PanelArrangement(() => window.localStorage);
        keys = new PanelKeys(arrangement);
    });

    afterEach(teardownDom);

    describe("answering while the machine is stopped", () => {
        let loop;
        let down;
        let target;

        beforeEach(() => {
            loop = stubLoop();
            target = new EventTarget();
            keys.answerWhileStopped(target, loop);
            ({ down } = owner(null, [{ key: "j", run: "down" }]));
        });

        const press = (key) => {
            const event = new KeyboardEvent("keypress", { key, cancelable: true });
            target.dispatchEvent(event);
            return event;
        };
        const ran = () => ({
            go: loop.go.mock.calls.length,
            step: loop.step.mock.calls.length,
            down: down.mock.calls.length,
        });

        it.each([
            [RunMode.running, "g", {}],
            [RunMode.running, "n", {}],
            [RunMode.running, "j", {}],
            [RunMode.paused, "g", { go: 1 }],
            [RunMode.paused, "n", { step: 1 }],
            [RunMode.paused, "j", { down: 1 }],
            [RunMode.debugging, "g", {}],
            [RunMode.debugging, "n", {}],
            [RunMode.debugging, "j", { down: 1 }],
            [RunMode.debugging, "q", {}],
        ])("while %s, %s runs %o, taking the key from the page only then", (mode, key, runs) => {
            loop.mode = mode;
            const event = press(key);
            expect(ran()).toEqual({ go: 0, step: 0, down: 0, ...runs });
            expect(event.defaultPrevented).toBe(Object.keys(runs).length > 0);
        });

        it.each([
            ["g", "a panel's text field", "watch-panel", "#watch-add", "go"],
            ["g", "the session dialog's name box", "session-dialog", "#session-name", "go"],
            ["n", "the session dialog's name box", "session-dialog", "#session-name", "step"],
            ["j", "the session dialog's name box", "session-dialog", "#session-name", "down"],
        ])("%s stays in %s, and is answered from elsewhere", (key, _, from, field, call) => {
            showFromIndexHtml(from);
            loop.mode = RunMode.paused;

            document.querySelector(field).focus();
            expect(press(key).defaultPrevented).toBe(false);
            expect(ran()[call]).toBe(0);

            document.activeElement.blur();
            press(key);
            expect(ran()[call]).toBe(1);
        });

        it("still resumes the machine from a control that takes no typing", () => {
            domFromIndexHtml("speaker-amount");
            loop.mode = RunMode.paused;
            document.getElementById("speaker-amount").focus();
            press("g");
            expect(loop.go).toHaveBeenCalledTimes(1);
        });
    });

    it("runs the action an open panel binds a key to, and claims nothing for a key nobody binds", () => {
        const memory = panel("memory");
        const actions = owner(memory, [{ key: "u", run: "forward" }]);
        expect(keys.press("u")).toBe(false);
        memory.open();
        expect(keys.press("u")).toBe(true);
        expect(actions.forward).toHaveBeenCalledTimes(1);
        expect(keys.press("q")).toBe(false);
    });

    it("gives a key two open panels bind to the one clicked most recently", () => {
        const disassembly = panel("disassembly");
        const memory = panel("memory");
        const fromDisassembly = owner(disassembly, [{ key: "n", run: "next" }]);
        const fromMemory = owner(memory, [{ key: "n", run: "next" }]);
        disassembly.open();
        memory.open();
        keys.press("n");
        expect(fromMemory.next).toHaveBeenCalledTimes(1);
        disassembly.panel.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        keys.press("n");
        expect(fromDisassembly.next).toHaveBeenCalledTimes(1);
        expect(fromMemory.next).toHaveBeenCalledTimes(1);
    });

    it("leaves a key to keys beneath every panel only when no open panel binds it", () => {
        const toolbar = panel("toolbar");
        const pause = owner(null, [{ key: "n", run: "frame" }]);
        const fromToolbar = owner(toolbar, [{ key: "n", run: "step" }]);
        keys.press("n");
        expect(pause.frame).toHaveBeenCalledTimes(1);
        toolbar.open();
        keys.press("n");
        expect(fromToolbar.step).toHaveBeenCalledTimes(1);
        expect(pause.frame).toHaveBeenCalledTimes(1);
    });
});

describe("Key tables", () => {
    afterEach(teardownDom);

    describe.each(Object.entries(Tables))("%s", (_, table) => {
        const handled = table.filter((row) => row.key);
        const documentedKeys = table.filter((row) => row.description).flatMap((row) => row.combo.split(" "));

        it("documents every key it handles, and handles every key it documents", () => {
            expect([...documentedKeys].sort()).toEqual(handled.map((row) => row.key).sort());
        });

        it("binds each key once", () => {
            expect(new Set(handled.map((row) => row.key)).size).toBe(handled.length);
        });
    });

    it("gives the debugger's run and step keys and its panels' keys apart", () => {
        const debuggerKeys = [ToolbarKeys, DisassemblyKeys, MemoryKeys].flatMap((table) =>
            table.filter((row) => row.key).map((row) => row.key),
        );
        expect(new Set(debuggerKeys).size).toBe(debuggerKeys.length);
    });

    it("makes a panel's line of keys from its labelled rows", () => {
        expect(keyLine(DisassemblyKeys)).toBe("c run to cursor · t breakpoint · j/k move · b back");
        expect(keyLine(MemoryKeys)).toBe("u/i/U/I ±1, ±8 rows");
    });

    it("makes Help's rows, a key cap for each key", () => {
        const rows = helpRows(MemoryKeys);
        expect(rows.map((row) => row.textContent)).toEqual([
            "u i U IMemory forward (u, U) or back (i, I), one row or eight",
        ]);
        expect([...rows[0].querySelectorAll(".key")].map((cap) => cap.textContent)).toEqual(["u", "i", "U", "I"]);
    });
});
