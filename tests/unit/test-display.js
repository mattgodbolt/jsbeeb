// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Display } from "../../src/web/display.js";
import { FakeAtomVideo, FakeVideo } from "../../src/video.js";
import { PassthroughFilter } from "../../src/video-filters/passthrough-filter.js";
import { LineGridRows } from "../../src/video-filters/pixel-grid.js";
import { MasterChromaThreshold, ModelBChromaThreshold } from "../../src/video-filters/pal-composite.js";
import { fakeAnimationFrames, teardownDom } from "./helpers.js";

const FbWidth = 1024;

const fakeCanvasFor = (element, filterClass, overrides = {}) => ({
    element,
    fb32: new Uint32Array(FbWidth * 625),
    paint: vi.fn(),
    setPersistence: vi.fn(),
    canPersist: true,
    filterClass,
    ...overrides,
});

describe("Display", () => {
    let animationFrames;
    let fakeCanvas;
    let screenCanvas;
    let notices;

    beforeEach(() => {
        animationFrames = fakeAnimationFrames();
        screenCanvas = document.createElement("canvas");
        notices = [];
    });

    afterEach(teardownDom);

    const make = (options = {}) => {
        const display = new Display({
            screenCanvas,
            model: { isMaster: false, isAtom: false },
            mode: "rgb",
            onNotice: ({ message }) => notices.push(message),
            makeCanvas: (canvasEl, filterClass) =>
                (fakeCanvas = fakeCanvasFor(canvasEl, filterClass, {
                    setFilter: vi.fn((newFilterClass) => (fakeCanvas.filterClass = newFilterClass)),
                })),
            ...options,
        });
        // The video chip paints once as it is built; the tests care about what
        // happens after that.
        animationFrames.run();
        display.presentScheduled = false;
        display.frames = 0;
        fakeCanvas?.paint.mockClear();
        return display;
    };

    const paintedFrom = (frameSkipCount = 0, fieldCount = 0) => ({
        fieldCount,
        fb32: new Uint32Array(FbWidth * 625),
        lineGrid: new Uint8Array(LineGridRows),
        lineBaseEven: 1,
        lineBaseOdd: 2,
        frameSkipCount,
        displayedArea: () => ({ x: 80, y: 12, width: 640, height: 512, teletext: false }),
    });
    const lastPainted = () => fakeCanvas.paint.mock.calls.at(-1)[4];

    it("sizes the canvas element for the mode before the context exists", () => {
        const display = make();
        const config = display.filterClass.getDisplayConfig();
        expect(screenCanvas.width).toBe(config.canvasWidth);
        expect(screenCanvas.height).toBe(config.canvasHeight);
    });

    it("coalesces paints into one present per animation frame", () => {
        const display = make();
        const painted = paintedFrom();
        painted.fb32.fill(7);
        display.onPaint(painted, 0, 10, FbWidth, 20);
        display.onPaint(painted, 0, 30, FbWidth, 40);
        expect(fakeCanvas.paint).not.toHaveBeenCalled();
        expect(animationFrames.pending).toBe(1);
        animationFrames.run();
        expect(fakeCanvas.paint).toHaveBeenCalledTimes(1);
        expect(fakeCanvas.paint.mock.calls[0].slice(0, 4)).toEqual([0, 30, FbWidth, 40]);
        expect(fakeCanvas.paint.mock.calls[0][4]).toMatchObject({ lineBaseEven: 1, lineBaseOdd: 2 });
        expect(fakeCanvas.fb32[30 * FbWidth]).toBe(7);
    });

    it("draws only when a frame has been painted since the last present", () => {
        const display = make();
        display.present();
        expect(fakeCanvas.paint).not.toHaveBeenCalled();
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        display.present();
        display.present();
        expect(fakeCanvas.paint).toHaveBeenCalledTimes(1);
    });

    it("releases the canvas when disposed, and presents nothing after, however late the paint", () => {
        const dispose = vi.fn();
        const display = make({
            makeCanvas: (canvasEl, filterClass) => (fakeCanvas = fakeCanvasFor(canvasEl, filterClass, { dispose })),
        });
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);

        display.dispose();
        animationFrames.run();
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        animationFrames.run();
        display.present();

        expect(dispose).toHaveBeenCalledTimes(1);
        expect(fakeCanvas.paint).not.toHaveBeenCalled();
    });

    // An element only ever hands out the first kind of context asked of it; here a WebGL one then fails to set up.
    const failWebGl = () => {
        const spent = new WeakSet();
        const drawnIn2d = new WeakSet();
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (type) {
            if (type !== "2d") {
                if (drawnIn2d.has(this)) return null;
                spent.add(this);
                return {};
            }
            if (spent.has(this)) return null;
            drawnIn2d.add(this);
            return { fillRect() {}, createImageData: () => ({ data: new Uint8ClampedArray(4) }) };
        });
        vi.spyOn(console, "log").mockImplementation(() => {});
        const holder = document.body.appendChild(document.createElement("div"));
        holder.append(screenCanvas);
        return holder;
    };
    const onFailedWebGl = (options) =>
        new Display({
            screenCanvas,
            model: { isMaster: false, isAtom: false },
            mode: "rgb",
            fakeVideo: true,
            onNotice: () => {},
            ...options,
        });

    it("puts back the canvas it was given when disposed, where WebGL failed and a 2D copy took its place", () => {
        const holder = failWebGl();
        const display = onFailedWebGl({ replaceCanvas: true });
        const copy = display.screenCanvas;
        expect(copy).not.toBe(screenCanvas);
        expect(holder.firstChild).toBe(copy);

        display.dispose();

        expect(holder.firstChild).toBe(screenCanvas);
        expect(holder.childNodes).toHaveLength(1);
    });

    it("leaves the copy in place while the next display is on it, which puts the first canvas back", () => {
        const holder = failWebGl();
        const last = onFailedWebGl({ replaceCanvas: true });
        const copy = last.screenCanvas;
        const next = onFailedWebGl({ screenCanvas: copy, replaceCanvas: true });

        last.dispose();
        expect(holder.firstChild).toBe(copy);

        next.dispose();
        expect(holder.firstChild).toBe(screenCanvas);
        expect(holder.childNodes).toHaveLength(1);
    });

    it("leaves the canvas in place and fails, where WebGL failed and it may not put a copy there", () => {
        const holder = failWebGl();
        expect(() => onFailedWebGl()).toThrow("Unable to get a 2D context");
        expect([...holder.childNodes]).toEqual([screenCanvas]);
    });

    it("applies a persistence to the canvas only while the filter that declares it is in use", () => {
        const display = make({ mode: "pal" });
        fakeCanvas.setPersistence.mockClear();
        display.setPersistence("rgbPersistenceMs", 20);
        expect(fakeCanvas.setPersistence).not.toHaveBeenCalled();
        display.setPersistence("palPersistenceMs", 40);
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(Math.exp(-0.5));
        display.setMode("rgb");
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(Math.exp(-1));
        display.setMode("xbr");
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(0);
    });

    it("gives a fallback display its own persistence, not the amount of the mode asked for", () => {
        const display = make({
            mode: "pal",
            makeCanvas: (canvasEl, filterClass) =>
                (fakeCanvas = fakeCanvasFor(canvasEl, PassthroughFilter, {
                    fallbackReason: `${filterClass.getDisplayConfig().name} declined`,
                })),
        });
        fakeCanvas.setPersistence.mockClear();
        display.setPersistence("palPersistenceMs", 40);
        expect(fakeCanvas.setPersistence).not.toHaveBeenCalled();
        display.setPersistence("rgbPersistenceMs", 20);
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(Math.exp(-1));
    });

    it("converts an afterglow with the Atom's shorter field", () => {
        const display = make({ mode: "rgb", model: { isMaster: false, isAtom: true } });
        display.setPersistence("rgbPersistenceMs", 50);
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(Math.exp(-1000 / 60 / 50));
    });

    it("keeps an afterglow within what the canvas can show, and takes anything else as none", () => {
        const display = make({ mode: "pal" });
        display.setPersistence("palPersistenceMs", 5000);
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(Math.exp(-20 / 500));
        display.setPersistence("palPersistenceMs", -1);
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(0);
        display.setPersistence("palPersistenceMs", 0);
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(0);
        display.setPersistence("palPersistenceMs", undefined);
        expect(fakeCanvas.setPersistence).toHaveBeenLastCalledWith(0);
    });

    it("copies only the rows it is told to, pixels and line grid alike, and presents the whole extent", () => {
        const display = make();
        const earlier = paintedFrom();
        earlier.fb32.fill(3);
        earlier.lineGrid = new Uint8Array(LineGridRows).fill(5);
        display.onPaint(earlier, 0, 10, FbWidth, 100);
        animationFrames.run();
        const partial = paintedFrom();
        partial.fb32.fill(7);
        partial.lineGrid = new Uint8Array(LineGridRows).fill(9);
        display.onPaint(partial, 0, 10, FbWidth, 100, 40);
        animationFrames.run();
        expect(fakeCanvas.fb32[39 * FbWidth]).toBe(7);
        expect(fakeCanvas.fb32[40 * FbWidth]).toBe(3);
        expect(lastPainted().lineGrid[39]).toBe(9);
        expect(lastPainted().lineGrid[40]).toBe(5);
        expect(fakeCanvas.paint.mock.calls.at(-1).slice(0, 4)).toEqual([0, 10, FbWidth, 100]);
    });

    it("tells the canvas how many fields have passed since the frame it last showed", () => {
        const display = make();
        display.onPaint(paintedFrom(0, 10), 0, 0, FbWidth, 8);
        animationFrames.run();
        display.onPaint(paintedFrom(0, 11), 0, 0, FbWidth, 8);
        animationFrames.run();
        expect(lastPainted().fields).toBe(1);
        display.onPaint(paintedFrom(0, 21), 0, 0, FbWidth, 8);
        animationFrames.run();
        expect(lastPainted().fields).toBe(10);
        display.onPaint(paintedFrom(0, 21), 0, 0, FbWidth, 8, 4);
        animationFrames.run();
        expect(lastPainted().fields).toBe(250);
        display.onPaint(paintedFrom(0, 5000), 0, 0, FbWidth, 8);
        animationFrames.run();
        expect(lastPainted().fields).toBe(250);
    });

    it("adds up the fields of paints that arrive before one animation frame", () => {
        const display = make();
        display.onPaint(paintedFrom(0, 10), 0, 0, FbWidth, 8);
        animationFrames.run();
        display.onPaint(paintedFrom(0, 11), 0, 0, FbWidth, 8);
        display.onPaint(paintedFrom(0, 12), 0, 0, FbWidth, 8);
        animationFrames.run();
        expect(lastPainted().fields).toBe(2);
    });

    it("owes the old picture nothing after a restore", () => {
        const display = make();
        display.onPaint(paintedFrom(0, 100), 0, 0, FbWidth, 8);
        animationFrames.run();
        const restored = paintedFrom(0, 103);
        restored.paintsAfresh = true;
        display.onPaint(restored, 0, 0, FbWidth, 8);
        animationFrames.run();
        expect(lastPainted().fields).toBe(250);
        expect(restored.paintsAfresh).toBe(false);
        display.onPaint(paintedFrom(0, 104), 0, 0, FbWidth, 8);
        animationFrames.run();
        expect(lastPainted().fields).toBe(1);
    });

    it("replaces the picture on a mode change rather than glowing the old mode through it", () => {
        const display = make({ mode: "pal" });
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        animationFrames.run();
        display.setMode("rgb");
        animationFrames.run();
        expect(lastPainted().fields).toBe(250);
    });

    it("reports no persistence setting where the canvas cannot keep a picture", () => {
        const display = make({ mode: "pal" });
        fakeCanvas.canPersist = false;
        expect(display.persistenceSetting()).toBeUndefined();
        fakeCanvas.setPersistence.mockClear();
        display.setPersistence("palPersistenceMs", 40);
        expect(fakeCanvas.setPersistence).not.toHaveBeenCalled();
    });

    it("schedules another present once the first has run", () => {
        const display = make();
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        animationFrames.run();
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        expect(animationFrames.pending).toBe(1);
        animationFrames.run();
        expect(fakeCanvas.paint).toHaveBeenCalledTimes(2);
    });

    it("skips paints when told to, on a cycle of frameSkip frames", () => {
        const display = make({ frameSkip: 3 });
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        expect(animationFrames.pending).toBe(0);
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        expect(animationFrames.pending).toBe(1);
    });

    it("never skips a debug paint, and does not count it against the cycle", () => {
        const display = make({ frameSkip: 3 });
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8, 4);
        expect(animationFrames.pending).toBe(1);
        animationFrames.run();
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        expect(animationFrames.pending).toBe(0);
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        expect(animationFrames.pending).toBe(1);
    });

    describe("the frame hook", () => {
        it("is told each whole frame painted, its pixels the frame's alone, and nothing once removed", () => {
            const display = make();
            const told = [];
            const hook = display.onFrame(({ pixels, ...frame }) =>
                told.push({ bytes: pixels.length, first: pixels[0], ...frame }),
            );
            const video = paintedFrom(0, 7);
            video.fb32 = new Uint32Array(FbWidth * FbWidth);
            video.fb32[0] = 0xff000042;
            display.onPaint(video, 0, 10, FbWidth, 100);
            hook.remove();
            display.onPaint(video, 0, 10, FbWidth, 100);
            expect(told).toEqual([
                {
                    bytes: FbWidth * 625 * 4,
                    first: 0x42,
                    width: FbWidth,
                    height: 625,
                    minx: 0,
                    miny: 10,
                    maxx: FbWidth,
                    maxy: 100,
                    fieldCount: 7,
                    displayed: video.displayedArea(),
                },
            ]);
        });

        it.each([
            ["a frame the display skips", { frameSkip: 2 }, undefined],
            ["the debugger's paint of part of a frame", {}, 40],
        ])("is not told of %s", (_what, options, paintedTo) => {
            const display = make(options);
            const hook = vi.fn();
            display.onFrame(hook);
            display.onPaint(paintedFrom(), 0, 0, FbWidth, 100, paintedTo);
            display.onPaint(paintedFrom(), 0, 0, FbWidth, 100);
            expect(hook).toHaveBeenCalledOnce();
        });

        it("reports a hook that throws as the page's error, tells the others, and presents the frame", () => {
            const display = make();
            const reported = vi.fn();
            vi.stubGlobal("reportError", reported);
            const later = vi.fn();
            display.onFrame(() => {
                throw new Error("the page's bug");
            });
            display.onFrame(later);
            display.onPaint(paintedFrom(), 0, 0, FbWidth, 100);
            expect([reported.mock.calls[0][0].message, later.mock.calls.length, animationFrames.pending]).toEqual([
                "the page's bug",
                1,
                1,
            ]);
        });
    });

    describe("with a crop", () => {
        const crop = { left: 115, top: 45, right: 130, bottom: 30 };

        const shown = () => fakeCanvas.paint.mock.lastCall.slice(0, 4);

        it("shows what is left, and tells the frame hook of it all", () => {
            const display = make({ crop });
            const hook = vi.fn();
            display.onFrame(hook);
            display.onPaint(paintedFrom(), 80, 12, 976, 612);
            display.present();
            expect(shown()).toEqual([195, 57, 846, 582]);
            expect(hook.mock.lastCall[0]).toMatchObject({ minx: 80, miny: 12, maxx: 976, maxy: 612 });
        });

        it("shows the frame it is told of with a crop set from the hook", () => {
            const display = make({ crop });
            display.onFrame(() => (display.crop = { ...crop, left: 131, right: 114 }));
            display.onPaint(paintedFrom(), 80, 12, 976, 612);
            display.present();
            expect(shown()).toEqual([211, 57, 862, 582]);
        });

        it("shows the last frame again when the crop changes, and not when it is set to what it was", () => {
            const display = make({ crop });
            display.onPaint(paintedFrom(), 80, 12, 976, 612);
            display.present();
            display.crop = { ...crop };
            display.present();
            expect(fakeCanvas.paint).toHaveBeenCalledTimes(1);

            display.crop = null;
            display.present();
            expect(lastPainted().fields).toBe(250);
            expect(shown()).toEqual([80, 12, 976, 612]);
            expect([screenCanvas.width, screenCanvas.height]).toEqual([896, 600]);
            expect(() => (display.crop = { top: -1 })).toThrow("whole number of pixels");
        });

        it("places a point on the canvas where it would be without the crop", () => {
            const display = make({ crop });
            display.onPaint(paintedFrom(), 80, 12, 976, 612);
            expect(display.uncroppedPoint({ x: 0, y: 1 })).toEqual({ x: 115 / 896, y: 570 / 600 });
        });

        it.each([
            [{ left: -1 }, "whole number of pixels"],
            [{ left: "10" }, "whole number of pixels"],
            [{ left: 500, right: 500 }, "leaves no picture"],
        ])("refuses %j", (crop, message) => {
            expect(() => make({ crop })).toThrow(message);
        });

        it("makes the canvas smaller by as much", () => {
            const { canvasWidth, canvasHeight } = make({ crop }).filterClass.getDisplayConfig();
            expect([screenCanvas.width, screenCanvas.height]).toEqual([canvasWidth - 245, canvasHeight - 75]);
        });
    });

    it("puts the last whole frame back over a paint down to the beam", () => {
        const display = make();
        const paint = (value, paintedTo) => {
            const video = { ...paintedFrom(), lineBaseEven: value };
            video.fb32.fill(value);
            video.lineGrid.fill(value);
            display.onPaint(video, 0, 0, FbWidth, 625, paintedTo);
        };
        paint(3);
        paint(7, 40);
        expect(fakeCanvas.fb32[0]).toBe(7);
        display.showWholeFrame();
        display.present();
        const { lineGrid, lineBaseEven } = lastPainted();
        expect([fakeCanvas.fb32[0], lineGrid[0], lineBaseEven]).toEqual([3, 3, 3]);
    });

    describe("the last whole frame's image", () => {
        const Area = { x: 80, y: 12, width: 640, height: 512, teletext: false };
        const paintFilled = (display, value, { paintedTo, area = Area } = {}) => {
            const video = { ...paintedFrom(), displayedArea: () => area };
            video.fb32.fill(value);
            video.fb32[Math.max(area?.y ?? 0, 0) * FbWidth + Math.max(area?.x ?? 0, 0)] = value + 1;
            display.onPaint(video, 0, 0, FbWidth, 625, paintedTo);
        };
        const opaque = (value) => (0xff000000 | value) >>> 0;

        it.each([
            ["the whole frame", false, Area, [FbWidth, 625, opaque(3)]],
            ["the displayed area", true, Area, [640, 512, opaque(4)]],
            ["the whole frame, where there is no displayed area", true, null, [FbWidth, 625, opaque(4)]],
            [
                "the part in the frame, of an area past its right edge",
                true,
                { x: 900, y: 12, width: 200, height: 512 },
                [124, 512, opaque(4)],
            ],
            [
                "the part in the frame, of an area starting left of it",
                true,
                { x: -4, y: 12, width: 640, height: 512 },
                [636, 512, opaque(4)],
            ],
            [
                "the part in the frame, of an area past its bottom",
                true,
                { x: 80, y: 600, width: 640, height: 50 },
                [640, 25, opaque(4)],
            ],
            [
                "the whole frame, where the area is empty",
                true,
                { x: 80, y: 12, width: 0, height: 512 },
                [FbWidth, 625, opaque(3)],
            ],
        ])("is %s, opaque", (_what, displayed, area, expected) => {
            const display = make();
            paintFilled(display, 3, { area });
            const { width, height, data } = display.frameImage({ displayed });
            expect([width, height, new Uint32Array(data.buffer)[0]]).toEqual(expected);
        });

        it("stays the last whole frame and its displayed area while the debugger paints part of the next", () => {
            const display = make();
            const image = () => {
                const { width, data } = display.frameImage({ displayed: true });
                return [width, new Uint32Array(data.buffer)[0]];
            };
            paintFilled(display, 3);
            paintFilled(display, 7, { paintedTo: 40, area: { x: 0, y: 0, width: 320, height: 256 } });
            const whileStepping = image();
            paintFilled(display, 9);
            expect([whileStepping, image()]).toEqual([
                [640, opaque(4)],
                [640, opaque(10)],
            ]);
        });
    });

    describe("running fast", () => {
        it("moves the skip into the video chip and back out again", () => {
            const display = make();
            display.setSpeedy(true);
            expect(display.video.frameSkipCount).toBe(9);
            display.setSpeedy(false);
            expect(display.video.frameSkipCount).toBe(0);
        });

        it("keeps a deeper configured frameSkip, rounded up to alternate interlace fields", () => {
            const display = make({ frameSkip: 100 });
            display.setSpeedy(true);
            expect(display.video.frameSkipCount).toBe(101);
        });

        it("presents every frame the chip paints rather than skipping twice", () => {
            const display = make({ frameSkip: 3 });
            display.setSpeedy(true);
            display.onPaint(paintedFrom(display.video.frameSkipCount), 0, 0, FbWidth, 8);
            expect(animationFrames.pending).toBe(1);
        });
    });

    it("copies the interlace bases and line grid as it is painted, for the presenter", () => {
        const display = make();
        const from = {
            fb32: new Uint32Array(FbWidth * 625),
            lineGrid: new Uint8Array([1, 2, 3]),
            lineBaseEven: 5,
            lineBaseOdd: 6,
            phaseBaseEven: 0.25,
            phaseBaseOdd: 0.75,
            displayedArea: () => null,
        };
        display.onPaint(from, 0, 0, FbWidth, 8);
        Object.assign(from, {
            lineGrid: new Uint8Array(3),
            lineBaseEven: 0,
            lineBaseOdd: 0,
            phaseBaseEven: 0,
            phaseBaseOdd: 0,
        });
        animationFrames.run();
        expect(lastPainted()).toMatchObject({
            lineBaseEven: 5,
            lineBaseOdd: 6,
            phaseBaseEven: 0.25,
            phaseBaseOdd: 0.75,
        });
        expect([...lastPainted().lineGrid.subarray(0, 4)]).toEqual([1, 2, 3, 0]);
    });

    it("hands over the timing counters and starts them afresh", () => {
        const display = make();
        display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
        animationFrames.run();
        expect(display.takePaintMs()).toBeGreaterThanOrEqual(0);
        expect(display.takePaintMs()).toBe(0);
        expect(display.takePresentMs()).toBeGreaterThanOrEqual(0);
        expect(display.takePresentMs()).toBe(0);
    });

    it("says when the filter asked for is not what was built", () => {
        make({
            makeCanvas: (canvasEl, filterClass) =>
                (fakeCanvas = fakeCanvasFor(
                    canvasEl,
                    class Other {
                        static getDisplayConfig() {
                            return filterClass.getDisplayConfig();
                        }
                    },
                    { fallbackReason: "no WebGL" },
                )),
        });
        expect(notices).toEqual([expect.stringContaining("no WebGL")]);
    });

    describe("VideoNuLA colours in the TV view", () => {
        const writeNulaColour = (display, index, red, green, blue) => {
            display.video.ula.write(3, (index << 4) | red);
            display.video.ula.write(3, (green << 4) | blue);
        };
        const showing = (mode) => {
            const onNulaOverComposite = vi.fn();
            const display = make({ mode, hasVideoNula: true, onNulaOverComposite });
            return { display, onNulaOverComposite };
        };

        it("tells whoever asked when the TV view shows levels between off and full", () => {
            const { display, onNulaOverComposite } = showing("pal");
            writeNulaColour(display, 1, 15, 15, 15);
            expect(onNulaOverComposite).not.toHaveBeenCalled();
            writeNulaColour(display, 1, 8, 0, 0);
            expect(onNulaOverComposite).toHaveBeenCalledTimes(1);
        });

        it("tells nobody in the RGB view, until the TV view is chosen", () => {
            const { display, onNulaOverComposite } = showing("rgb");
            writeNulaColour(display, 1, 8, 0, 0);
            expect(onNulaOverComposite).not.toHaveBeenCalled();
            display.setMode("pal");
            expect(onNulaOverComposite).toHaveBeenCalledTimes(1);
        });

        it("has the TV view take chroma from channels on or off for any field a colour needed it in", () => {
            const { display } = showing("pal");
            const paintField = (...reds) => {
                for (const red of reds) writeNulaColour(display, 1, red, 0, 0);
                display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
            };
            const presented = () => {
                animationFrames.run();
                return lastPainted().quantiseChroma;
            };
            paintField(15);
            expect(presented()).toBe(false);
            paintField(8, 15);
            expect(presented()).toBe(true);
            paintField();
            expect(presented()).toBe(false);
            paintField(8);
            writeNulaColour(display, 1, 15, 0, 0);
            expect(presented()).toBe(true);
        });

        it.each([
            ["a Model B", false, ModelBChromaThreshold],
            ["a Master", true, MasterChromaThreshold],
        ])("gives the TV view the chroma threshold of %s", (_, isMaster, threshold) => {
            const display = make({ mode: "pal", model: { isMaster, isAtom: false } });
            display.onPaint(paintedFrom(), 0, 0, FbWidth, 8);
            animationFrames.run();
            expect(lastPainted().chromaThreshold).toBe(threshold);
        });
    });

    it.each([
        ["a BBC", false, FakeVideo],
        ["an Atom, with its field sync", true, FakeAtomVideo],
    ])("gives %s the fake video chip when asked", (_, isAtom, chip) => {
        const display = make({ fakeVideo: true, model: { isMaster: false, isAtom } });
        expect(display.video.constructor).toBe(chip);
    });
});
