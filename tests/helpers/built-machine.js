import { vi } from "vitest";

import { buildMachine } from "../../src/web/build-machine.js";
import { findModel } from "../../src/models.js";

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

/**
 * A Model B built on a canvas in the page, its keys listened for on the canvas's parent, without WebGL or disc noise;
 * `options` go over those, each group key by key.
 */
export function built({ input, tuning, sound, ...options } = {}) {
    const target = document.body.appendChild(document.createElement("div"));
    return buildMachine({
        canvas: target.appendChild(document.createElement("canvas")),
        model: findModel("B-DFS1.2"),
        input: { target, ...input },
        tuning: { gl: false, ...tuning },
        sound: { discNoise: false, ...sound },
        ...options,
    });
}

/** As `built`, initialised and running. */
export async function runningMachine(options) {
    const parts = built(options);
    await parts.beeb.initialise();
    parts.loop.go();
    return parts;
}
