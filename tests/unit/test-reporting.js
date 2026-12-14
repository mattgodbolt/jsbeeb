// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerMicrophone, answerNotices, reportLoadFailure } from "../../src/web/reporting.js";
import { NoticeEvent, NoticeKind } from "../../src/notice.js";
import { MicrophoneEvent, MicrophoneState } from "../../src/web/analogue-inputs.js";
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

    describe("answering notices", () => {
        it.each([
            [NoticeKind.general, [], [], ["Words"]],
            [NoticeKind.unsavedChanges, [], [], ["Words Use the drive's Save button to keep a copy."]],
            [NoticeKind.missingVideoNula, ["Words"], [], []],
            [NoticeKind.nulaOverComposite, [], ["Words"], []],
        ])("gives a %s notice to its answer, and any toast its quiet key", (kind, missing, overComposite, toasted) => {
            const answers = { missingVideoNula: vi.fn(), nulaOverComposite: vi.fn() };
            answerNotices(answers)(new NoticeEvent({ kind, message: "Words", quietKey: "quietDiscNotSaved" }));
            expect(answers.missingVideoNula.mock.calls.map(([{ message }]) => message)).toEqual(missing);
            expect(answers.nulaOverComposite.mock.calls.map(([{ message }]) => message)).toEqual(overComposite);
            expect(toasts()).toEqual(toasted.map((words) => expect.stringContaining(words)));
            for (const quieten of document.querySelectorAll(".toast input")) quieten.click();
            expect(Object.keys(window.localStorage)).toEqual(toasted.map(() => "quietDiscNotSaved"));
        });

        it("knows no other kind", () => {
            const answer = answerNotices({ missingVideoNula: vi.fn(), nulaOverComposite: vi.fn() });
            expect(() => answer(new NoticeEvent({ kind: "other", message: "Words" }))).toThrow("Unknown notice kind");
        });
    });

    describe("answering the microphone", () => {
        it.each([
            [MicrophoneState.requesting, undefined, ["Requesting microphone access..."], 0],
            [MicrophoneState.connected, undefined, ["Microphone connected successfully"], 0],
            [MicrophoneState.failed, "denied", ["Error: denied"], 1],
            [MicrophoneState.noChannel, undefined, [], 1],
        ])("shows %s and turns the setting off as it must", (state, reason, shown, turnedOff) => {
            const showStatus = vi.fn();
            const turnOff = vi.fn();
            answerMicrophone({ showStatus, turnOff })(new MicrophoneEvent({ state, reason }));
            expect(showStatus.mock.calls.flat()).toEqual(shown);
            expect(turnOff).toHaveBeenCalledTimes(turnedOff);
        });

        it("knows no other state", () => {
            const answer = answerMicrophone({ showStatus: vi.fn(), turnOff: vi.fn() });
            expect(() => answer(new MicrophoneEvent({ state: "other" }))).toThrow("Unknown microphone state");
        });
    });
});
