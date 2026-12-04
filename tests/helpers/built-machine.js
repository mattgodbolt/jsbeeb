import { vi } from "vitest";

import { buildMachine } from "../../src/web/build-machine.js";
import { RecentMedia } from "../../src/web/media-catalogue.js";
import { GamePad } from "../../src/web/gamepads.js";
import { PanelKeys } from "../../src/web/panel-keys.js";
import { PanelArrangement } from "../../src/web/floating-panel.js";
import { DriveTracks } from "../../src/url-params.js";
import { findModel } from "../../src/models.js";

const settingsFor = (model, overrides) => ({
    model,
    displayMode: "rgb",
    keyLayout: "physical",
    tubeCpuMultiplier: 1,
    coProcessor: false,
    hasMusic5000: false,
    hasTeletextAdaptor: false,
    hasMidiInterface: false,
    hasEconet: false,
    set() {},
    ...overrides,
});

const dbgr = {
    setCpu() {},
    debug() {},
    hide() {},
    replacingState() {},
    toggleDebugger() {},
    togglePanels() {},
    showScreenByteAt: () => false,
    offerScreenByteAt: () => false,
};

/** Gives each canvas in jsdom a 2D context that draws nothing; returns them by canvas. */
export function stubCanvasContexts() {
    const contexts = new Map();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function () {
        if (!contexts.has(this))
            contexts.set(this, {
                fillRect() {},
                createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
                putImageData() {},
                drawImage: vi.fn(),
            });
        return contexts.get(this);
    });
    return contexts;
}

/** A Model B built on a canvas in the page, with `settings` and `options` over a plain set of each. */
export function built(settings = {}, options = {}) {
    const model = findModel("B-DFS1.2");
    const target = document.body.appendChild(document.createElement("div"));
    const canvas = target.appendChild(document.createElement("canvas"));
    return buildMachine({
        canvas,
        model,
        settings: settingsFor(model, settings),
        parsedQuery: { glEnabled: false, noseek: true },
        cmosStorage: () => window.localStorage,
        recent: new RecentMedia(null),
        keyboardTarget: target,
        driveTracks: [DriveTracks.auto, DriveTracks.auto],
        gamepad: new GamePad(model),
        midiOutput: null,
        dbgr,
        keys: new PanelKeys(new PanelArrangement(() => window.localStorage)),
        actions: { openRewind() {}, openPrinter() {}, openMedia() {} },
        isSnapshotFile: () => false,
        loadSnapshot: async () => false,
        confirm: async () => false,
        onNotice() {},
        onLoadFailure() {},
        onAudioState() {},
        onMicrophoneStatus() {},
        ...options,
    });
}

/** As `built`, started and running. */
export async function runningMachine(settings) {
    const parts = built(settings);
    await parts.machine.start({ media: parts.media, autoBoot: parts.autoBoot });
    parts.loop.go();
    return parts;
}
