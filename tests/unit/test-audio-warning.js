// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AudioState } from "../../src/web/audio-handler.js";
import { AudioWarning } from "../../src/web/audio-warning.js";
import { domFromIndexHtml, pressKeepsFocus, teardownDom } from "./helpers.js";

describe("AudioWarning", () => {
    let resume;
    let warning;

    beforeEach(() => {
        domFromIndexHtml("audio-warning");
        resume = vi.fn();
        warning = new AudioWarning(document.getElementById("audio-warning"), resume);
    });

    afterEach(teardownDom);

    const banner = () => document.getElementById("audio-warning");
    const shown = () => banner().style.display !== "none" && banner().style.opacity !== "0";

    it("starts hidden, and resumes the sound when pressed", () => {
        expect(shown()).toBe(false);
        banner().dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        expect(resume).toHaveBeenCalledOnce();
    });

    it.each([
        ["suspended", [[AudioState.suspended]], true, "Your browser has suspended audio"],
        ["running again", [[AudioState.suspended], [AudioState.running]], false, "Your browser has suspended audio"],
        [
            "failed",
            [[AudioState.failed, "Blocked by an extension"]],
            true,
            "could not be started (Blocked by an extension)",
        ],
    ])("shows the sound %s", (_, states, isShown, text) => {
        for (const [state, reason] of states) warning.show(state, reason);
        expect(shown()).toBe(isShown);
        expect(banner().textContent).toContain(text);
        expect(banner().querySelector(".btn-close")).toBe(null);
    });

    it("refuses a state it does not know", () => {
        expect(() => warning.show("muted")).toThrow('Unknown audio state "muted"');
    });

    it("says how to get an audio worklet, and closes without taking the keyboard", () => {
        warning.show(AudioState.noWorklet);
        expect(shown()).toBe(true);
        expect(banner().textContent).toContain("No audio worklet API");
        expect(banner().querySelector("a").hostname).toBe("localhost");
        const close = banner().querySelector(".btn-close");
        expect(pressKeepsFocus(close)).toBe(true);
        close.click();
        expect(shown()).toBe(false);
    });
});
