// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fillHelp } from "../../src/web/help.js";
import { labelPageShortcuts, pageShortcuts, shortcutLabel, Shortcuts } from "../../src/web/shortcuts.js";
import { RunMode } from "../../src/web/emulation-loop.js";
import { domFromIndexHtml, stubLoop, teardownDom } from "./helpers.js";

const readme = readFileSync("README.md", "utf8");

describe("Emulator shortcuts", () => {
    it("puts every shortcut on Alt, leaving Ctrl to the emulated machine", () => {
        for (const { combo } of Shortcuts) expect(combo.startsWith("Alt-")).toBe(true);
    });

    it("names a handler for every shortcut that is not documentation for another", () => {
        for (const shortcut of Shortcuts) {
            if (!shortcut.key) continue;
            expect(shortcut.run, shortcut.combo).toBeTruthy();
        }
    });

    describe("on the page", () => {
        const page = () => ({
            dbgr: { toggleDebugger: vi.fn(), togglePanels: vi.fn() },
            loop: Object.assign(stubLoop(), { toggleFastAsPossible: vi.fn() }),
            frontPanel: { checkPrinterWindow: vi.fn() },
            rewindUI: { open: vi.fn() },
            mediaWindow: { openFor: vi.fn() },
        });
        const Rows = [
            ["S", false, RunMode.running, ({ dbgr }) => dbgr.toggleDebugger, []],
            ["D", false, RunMode.running, ({ dbgr }) => dbgr.togglePanels, []],
            ["P", false, RunMode.running, ({ loop }) => loop.stop, [false]],
            ["P", false, RunMode.paused, ({ loop }) => loop.go, []],
            ["P", false, RunMode.debugging, ({ loop }) => loop.go, []],
            ["T", false, RunMode.running, ({ loop }) => loop.toggleFastAsPossible, []],
            ["B", false, RunMode.running, ({ frontPanel }) => frontPanel.checkPrinterWindow, []],
            ["W", false, RunMode.running, ({ rewindUI }) => rewindUI.open, []],
            ["M", false, RunMode.running, ({ mediaWindow }) => mediaWindow.openFor, [0]],
            ["M", true, RunMode.running, ({ mediaWindow }) => mediaWindow.openFor, [1]],
            ["C", false, RunMode.running, ({ mediaWindow }) => mediaWindow.openFor, ["tape"]],
        ];

        it.each(Rows)("Alt-%s, Shift %s, while %s, calls what it should with %j", (key, shift, mode, called, args) => {
            const parts = page();
            parts.loop.mode = mode;
            const expected = called(parts);
            pageShortcuts(() => parts)
                .find((shortcut) => shortcut.key === key)
                .run(shift);
            expect(expected.mock.calls).toEqual([args]);
        });

        it("has a row above for every shortcut with a key", () => {
            expect(pageShortcuts(page).map(({ key }) => key)).toEqual([...new Set(Rows.map(([key]) => key))]);
        });
    });

    it("is listed in the README, exactly and in the same words", () => {
        const listed = [...readme.matchAll(/^\| `(Alt-[^`]+)` +\| (.+?) +\|$/gm)].map(([, combo, description]) => ({
            combo,
            description,
        }));
        expect(listed).toEqual(Shortcuts.map(({ combo, description }) => ({ combo, description })));
    });
});

describe("Shortcut labels", () => {
    afterEach(teardownDom);

    it("leave Alt as it is off a Mac", () => {
        expect(shortcutLabel("Alt-Shift-M", false)).toBe("Alt-Shift-M");
    });

    it.each([
        ["Alt-T", "⌥T"],
        ["Alt-Shift-M", "⌥⇧M"],
        ["Alt-1 to Alt-8", "⌥1 to ⌥8"],
        ["the left Alt", "the left ⌥"],
        ["Alternatively, press Alt-B", "Alternatively, press ⌥B"],
    ])("turn %s into %s on a Mac", (text, label) => {
        expect(shortcutLabel(text, true)).toBe(label);
    });

    const pageLabels = () => ({
        help: [...document.querySelectorAll("#help .key")].map((key) => key.textContent).filter((t) => /Alt|⌥/.test(t)),
        tooltips: [...document.querySelectorAll("#leds [title]")].map((el) => el.title).filter((t) => /Alt|⌥/.test(t)),
    });

    it("relabel the help's caps and the tooltips on a Mac, and leave them as they are off one", () => {
        domFromIndexHtml("help", "leds");
        fillHelp();
        labelPageShortcuts(false);
        const offMac = pageLabels();
        expect(offMac.help).toContain("Alt-S");
        expect(offMac.tooltips).toEqual([expect.stringContaining("Alt-T"), expect.stringContaining("Alt-T")]);
        labelPageShortcuts(true);
        const onMac = pageLabels();
        expect(onMac.help).toEqual(offMac.help.map((text) => shortcutLabel(text, true)));
        expect(onMac.tooltips).toEqual([expect.stringContaining("⌥T"), expect.stringContaining("⌥T")]);
        expect(JSON.stringify(onMac)).not.toContain("Alt");
    });
});
