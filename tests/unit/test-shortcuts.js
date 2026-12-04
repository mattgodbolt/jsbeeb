// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fillHelp } from "../../src/web/help.js";
import { labelPageShortcuts, shortcutLabel, Shortcuts, shortcutsRunning } from "../../src/web/shortcuts.js";
import { domFromIndexHtml, teardownDom } from "./helpers.js";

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

    it("runs each keyed row's runner with whether Shift is held, and refuses a row nothing runs", () => {
        const keyed = Shortcuts.filter(({ key }) => key);
        const runners = Object.fromEntries(keyed.map(({ run }) => [run, vi.fn()]));
        const shortcuts = shortcutsRunning(runners);
        for (const [index, { run }] of shortcuts.entries()) run(index % 2 === 1);
        expect(shortcuts.map(({ key }) => key)).toEqual(keyed.map(({ key }) => key));
        expect(keyed.map(({ run }) => runners[run].mock.calls)).toEqual(keyed.map((_, index) => [[index % 2 === 1]]));
        delete runners.togglePause;
        expect(() => shortcutsRunning(runners)).toThrow("Nothing runs Alt-P");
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
