// @vitest-environment jsdom
import { addBrowserDiscs, localDisc } from "../../src/web/local-disc.js";
import { afterEach, describe, it, expect, vi } from "vitest";
import { DiscLayout } from "../../src/disc.js";
import { uint8ArrayToString } from "../../src/binary.js";
import { MediaLoader } from "../../src/web/media-loader.js";
import { teardownDom, toasts } from "./helpers.js";

const writeTrack = (created, trackNum) => {
    created.writePulses(false, trackNum, 0, 0);
    created.flushWrites();
};

describe("a disc held in browser local storage", () => {
    const stubStorage = (localStorage) => vi.stubGlobal("window", { localStorage });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("keeps its changes", () => {
        const stored = {};
        stubStorage({ setItem: (key, value) => (stored[key] = value) });

        const created = localDisc("kept.ssd", DiscLayout.contiguous);
        writeTrack(created, 0);

        expect(created.savesChanges).toBe(true);
        expect(stored["disc_kept.ssd"]).toBeTypeOf("string");
    });

    it("opens a disc the browser already holds, without writing it back", () => {
        const image = new Uint8Array(80 * 10 * 256);
        image[0] = 0x41;
        const setItem = vi.fn();
        stubStorage({ "disc_kept.ssd": uint8ArrayToString(image), setItem });
        const opened = localDisc("kept.ssd", DiscLayout.contiguous);
        expect(opened.name).toBe("kept.ssd");
        expect(setItem).not.toHaveBeenCalled();
    });

    it("is kept from the moment it is made, written to or not", () => {
        const stored = {};
        stubStorage({ setItem: (key, value) => (stored[key] = value) });
        localDisc("fresh.ssd", DiscLayout.contiguous);
        expect(stored["disc_fresh.ssd"]).toBeTypeOf("string");
    });

    it("reports a refused write once however many tracks are written", () => {
        const refusal = new Error("QuotaExceededError");
        stubStorage({
            setItem: () => {
                throw refusal;
            },
        });
        const refused = [];

        const created = localDisc("full.ssd", DiscLayout.contiguous, (error) => refused.push(error));
        for (const trackNum of [0, 1, 2]) writeTrack(created, trackNum);

        // The refusal of the fresh disc itself counts as the one report.
        expect(refused).toEqual([refusal]);
    });

    it.each([
        [
            "throws",
            {
                get localStorage() {
                    throw new DOMException("The operation is insecure.", "SecurityError");
                },
            },
        ],
        ["gives null", { localStorage: null }],
    ])("opens and reports at once when the browser's storage getter %s", (_, refusingWindow) => {
        vi.stubGlobal("window", refusingWindow);
        const refused = [];

        const created = localDisc("blocked.ssd", DiscLayout.contiguous, (error) => refused.push(error));
        writeTrack(created, 0);

        expect(created.name).toBe("blocked.ssd");
        expect(refused).toHaveLength(1);
    });

    it("says nothing while the writes are being stored", () => {
        stubStorage({ setItem: () => {} });
        let refusals = 0;

        writeTrack(
            localDisc("fine.ssd", DiscLayout.contiguous, () => refusals++),
            0,
        );

        expect(refusals).toBe(0);
    });
});

describe("addBrowserDiscs", () => {
    afterEach(teardownDom);

    const media = () => {
        const loader = new MediaLoader({ processor: {}, model: {}, drives: {} });
        addBrowserDiscs(loader);
        return loader;
    };

    it("lists the discs this browser keeps among what the loader offers", async () => {
        window.localStorage.setItem("disc_saves.ssd", "");
        const { descriptors } = await media().listAll();
        expect(descriptors.filter((d) => d.source === "browser").map((d) => d.ref)).toEqual(["local:saves.ssd"]);
    });

    it("opens one by name, saying once, naming Save, when the browser will not store a write", async () => {
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("QuotaExceededError");
        });
        const disc = await media().loadDiscImage("local:full.ssd", DiscLayout.contiguous);
        expect(disc.name).toBe("full.ssd");
        writeTrack(disc, 0);
        writeTrack(disc, 1);
        expect(toasts()).toEqual([expect.stringContaining("Save button")]);
    });
});
