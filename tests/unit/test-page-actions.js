// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PageActions } from "../../src/web/page-actions.js";
import { captureDownloads, domFromIndexHtml, sentEvents, teardownDom } from "./helpers.js";

describe("PageActions", () => {
    let deps;
    let page;

    beforeEach(() => {
        domFromIndexHtml("header-bar", "audio-warning", "info", "econetfs");
        deps = {
            loop: { isRunning: vi.fn(() => true), setEmulationLead: vi.fn() },
            processor: { reset: vi.fn(), sysvia: { hasAnyKeyDown: vi.fn(() => false) }, filestore: null },
            keyboard: { clearKeys: vi.fn() },
            audioHandler: { setWindowFocused: vi.fn((focused) => (focused ? 20 : 0)) },
            rewindUI: { reset: vi.fn() },
            modals: { show: vi.fn(), hide: vi.fn() },
            parsedQuery: {},
            version: "1.2.3",
        };
    });

    afterEach(() => {
        page.dispose();
        return teardownDom();
    });

    const make = () => (page = new PageActions(deps));
    const click = (id) => {
        const event = new MouseEvent("click", { bubbles: true, cancelable: true });
        document.getElementById(id).dispatchEvent(event);
        return event;
    };

    it("reveals what the page keeps hidden until the script has run", () => {
        expect(document.querySelectorAll(".initially-hidden").length).toBeGreaterThan(0);
        make();
        expect(document.querySelectorAll(".initially-hidden")).toHaveLength(0);
    });

    it("stamps the version on the about dialog", () => {
        make();
        expect(document.getElementById("jsbeeb-version").textContent).toBe("Version 1.2.3");
    });

    describe("the reset menu", () => {
        it("hard resets the machine and forgets the rewind history", () => {
            make();
            expect(click("hard-reset").defaultPrevented).toBe(true);
            expect(deps.rewindUI.reset).toHaveBeenCalledTimes(1);
            expect(deps.processor.reset).toHaveBeenCalledWith(true);
        });

        it("soft resets the machine alone", () => {
            make();
            expect(click("soft-reset").defaultPrevented).toBe(true);
            expect(deps.rewindUI.reset).not.toHaveBeenCalled();
            expect(deps.processor.reset).toHaveBeenCalledWith(false);
        });
    });

    describe("the filestore", () => {
        it.each([
            ["hides the Econet file server menu item on a machine without Econet", null, "none"],
            ["keeps it on a machine with one", {}, ""],
        ])("%s", (_, econet, display) => {
            deps.processor.econet = econet;
            make();
            expect(document.getElementById("fsmenuitem").style.display).toBe(display);
        });

        it("does nothing on a machine without a filestore", () => {
            const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click");
            make();
            click("download-filestore-link");
            expect(anchorClick).not.toHaveBeenCalled();
        });

        it("saves the filestore's disc image", async () => {
            const downloads = captureDownloads();
            deps.processor.filestore = { scsi: new Uint8Array([1, 2, 3]) };
            make();
            click("download-filestore-link");
            expect(downloads().map(({ name }) => name)).toEqual(["scsi.dat"]);
            expect([...new Uint8Array(await downloads()[0].blob.arrayBuffer())]).toEqual([1, 2, 3]);
        });

        const pickScsiFile = async () => {
            const input = document.getElementById("fs_load");
            Object.defineProperty(input, "files", { value: [new File([new Uint8Array([1, 2, 3])], "scsi.dat")] });
            input.dispatchEvent(new Event("change"));
            // The handler reads the file asynchronously.
            await vi.waitFor(() => expect(input.value).toBe(""));
        };

        it("loads an uploaded SCSI image, restarts the filestore and closes the dialog, noting the upload", async () => {
            const sent = sentEvents();
            deps.processor.filestore = {};
            deps.processor.econet = {};
            make();
            await pickScsiFile();
            await vi.waitFor(() => expect(deps.modals.hide).toHaveBeenCalledWith("econetfs"));
            expect([...deps.processor.filestore.scsi]).toEqual([1, 2, 3]);
            expect(deps.processor.filestore.PC).toBe(0x400);
            expect(deps.processor.econet.receiveBlocks).toEqual([]);
            expect(sent("feature_used")).toEqual([{ feature: "econet_fileserver", action: "upload" }]);
        });

        it("quietly ignores an uploaded SCSI image when no filestore is fitted", async () => {
            make();
            await pickScsiFile();
            expect(deps.modals.hide).not.toHaveBeenCalled();
        });
    });

    describe("focus", () => {
        it("lets go of the keys and takes the unfocused audio lead when the window blurs", () => {
            make();
            window.dispatchEvent(new Event("blur"));
            expect(deps.keyboard.clearKeys).toHaveBeenCalledTimes(1);
            expect(deps.audioHandler.setWindowFocused).toHaveBeenCalledWith(false);
            expect(deps.loop.setEmulationLead).toHaveBeenCalledWith(0);
        });

        it("takes the focused audio lead back when the window focuses", () => {
            make();
            window.dispatchEvent(new Event("focus"));
            expect(deps.audioHandler.setWindowFocused).toHaveBeenCalledWith(true);
            expect(deps.loop.setEmulationLead).toHaveBeenCalledWith(20);
        });
    });

    describe("leaving the page", () => {
        const beforeUnload = () => {
            const event = new Event("beforeunload", { cancelable: true });
            window.dispatchEvent(event);
            return event;
        };

        it("warns when a key is held while running, since a shortcut probably caused this", () => {
            deps.processor.sysvia.hasAnyKeyDown.mockReturnValue(true);
            make();
            expect(beforeUnload().defaultPrevented).toBe(true);
        });

        it("lets a stopped machine, or one with no key down, go quietly", () => {
            make();
            expect(beforeUnload().defaultPrevented).toBe(false);
            deps.processor.sysvia.hasAnyKeyDown.mockReturnValue(true);
            deps.loop.isRunning.mockReturnValue(false);
            expect(beforeUnload().defaultPrevented).toBe(false);
        });
    });

    describe("dialogs the URL asks for", () => {
        it("opens the about and terms dialogs when named", () => {
            deps.parsedQuery = { about: true, "pp-tos": true };
            make();
            expect(deps.modals.show).toHaveBeenCalledWith("info");
            expect(deps.modals.show).toHaveBeenCalledWith("pp-tos");
        });

        it("opens nothing otherwise", () => {
            make();
            expect(deps.modals.show).not.toHaveBeenCalled();
        });
    });
});
