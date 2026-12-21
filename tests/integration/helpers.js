import path from "node:path";
import { fileURLToPath } from "node:url";

import { TestMachine } from "../../src/test-machine.js";
import { mode7Text } from "../helpers/mode7-text.js";
import { FbHeight, FbWidth } from "../helpers/frame-capturing-video.js";

const ScriptDir = path.dirname(fileURLToPath(import.meta.url));
export const RepoRoot = path.resolve(ScriptDir, "../..");
export const OutputDir = path.join(ScriptDir, "output");

export { mode7Text };

const ScreenColumns = 40;

/** The MODE 7 screen's non-blank lines, trimmed. */
export function screenLines(machine) {
    const text = mode7Text(machine);
    const lines = [];
    for (let i = 0; i < text.length; i += ScreenColumns) lines.push(text.slice(i, i + ScreenColumns).trim());
    return lines.filter((line) => line !== "");
}

/** A TestMachine run until the OS waits for keyboard input; undefined arguments take TestMachine's defaults. */
export async function bootedTestMachine(model, options, seconds) {
    const machine = new TestMachine(model, options);
    await machine.initialise();
    await machine.runUntilInput(seconds);
    return machine;
}

/** The bounding box of the framebuffer offsets `isIn` accepts, or null if it accepts none. */
export function boxWhere(isIn) {
    let box = null;
    for (let y = 0; y < FbHeight; ++y) {
        for (let x = 0; x < FbWidth; ++x) {
            if (!isIn(y * FbWidth + x)) continue;
            box ??= { left: x, top: y, right: x, bottom: y };
            box.left = Math.min(box.left, x);
            box.right = Math.max(box.right, x);
            box.bottom = y;
        }
    }
    return box;
}

/** The bounding box of the pixels that are not black, as a rectangle. */
export function litArea(fb32) {
    const box = boxWhere((offset) => (fb32[offset] & 0xffffff) !== 0);
    return { x: box.left, y: box.top, width: box.right + 1 - box.left, height: box.bottom + 1 - box.top };
}
