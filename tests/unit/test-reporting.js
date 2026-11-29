// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notify, reportLoadFailure } from "../../src/web/reporting.js";
import { NoticeEvent } from "../../src/notice.js";
import { teardownDom, toasts } from "./helpers.js";

describe("reporting", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(teardownDom);

    describe("reportLoadFailure", () => {
        it("toasts what could not be loaded and why", () => {
            reportLoadFailure("disc elite.ssd", new Error("404"));
            expect(toasts()).toEqual([expect.stringContaining("Could not load disc elite.ssd: 404")]);
        });

        it("keeps the full error on the console", () => {
            const error = new Error("404");
            reportLoadFailure("disc elite.ssd", error);
            expect(console.error).toHaveBeenCalledWith("Error loading disc elite.ssd:", error);
        });
    });

    describe("notify", () => {
        it("toasts a component's notice event", () => {
            notify(new NoticeEvent({ message: "Tape motor on", title: "Tape" }));
            expect(toasts()).toEqual([expect.stringContaining("Tape motor on")]);
        });
    });
});
