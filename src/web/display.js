import * as canvasLib from "./canvas.js";
import { MaxPersistenceMs, persistenceFromMs } from "./canvas.js";
import { FakeAtomVideo, FakeVideo, Video } from "../video.js";
import { LineGridRows } from "../video-filters/pixel-grid.js";
import { MasterChromaThreshold, ModelBChromaThreshold, PALCompositeFilter } from "../video-filters/pal-composite.js";
import { NoticeKind } from "../notice.js";

export const MissingVideoNulaNotice = Object.freeze({
    kind: NoticeKind.missingVideoNula,
    message: "This program tried to use a VideoNuLA, which isn't fitted.",
    title: "VideoNuLA",
    quietKey: "quietVideoNulaMissing",
});

export const NulaOverCompositeNotice = Object.freeze({
    kind: NoticeKind.nulaOverComposite,
    message:
        "This program sets VideoNuLA colours that only RGB really shows. The TV picture is our best guess at " +
        "what the BBC Micro's composite output makes of them.",
    title: "VideoNuLA",
    quietKey: "quietVideoNulaComposite",
});

// While running fast the state machines still run accurately, but painting is
// the most expensive part of jsbeeb, so most frames are skipped. Odd, so that
// interlaced modes (MODE 7) alternate fields across the frames that do paint.
const SpeedyFrameSkip = 9;

// More fields of decay than this leaves nothing at any setting: at the longest
// afterglow a field keeps 96%, and this many take that below a level.
const MaxDecayFields = 250;

const FrameWidth = 1024;
const FrameHeight = 625;
const NoCrop = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0 });
const WholeFrame = Object.freeze({ x: 0, y: 0, width: FrameWidth, height: FrameHeight });
// Rows the video chip never painted are zero, which a PNG would show as transparent.
const Opaque = 0xff000000;

/** The displays on each canvas element: the next machine's may be built on one before the last's is disposed of. */
const displaysOn = new WeakMap();

/** The part of a displayed area that lies in the frame, or null if none does; a program's CRTC can put it anywhere. */
function insideFrame(area) {
    if (!area) return null;
    const x = Math.max(area.x, 0);
    const y = Math.max(area.y, 0);
    const width = Math.min(area.x + area.width, FrameWidth) - x;
    const height = Math.min(area.y + area.height, FrameHeight) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** `crop` with each side given, having checked them. */
function checkedCrop(crop, { canvasWidth, canvasHeight }) {
    const { left = 0, top = 0, right = 0, bottom = 0, ...unknown } = crop;
    if (Object.keys(unknown).length) throw new Error(`Unknown crop options: ${Object.keys(unknown).join(", ")}`);
    const sides = Object.freeze({ left, top, right, bottom });
    if (!Object.values(sides).every((side) => Number.isInteger(side) && side >= 0))
        throw new Error("Each side of a crop must be a whole number of pixels, 0 or more");
    if (left + right >= canvasWidth || top + bottom >= canvasHeight) throw new Error("The crop leaves no picture");
    return sides;
}

/**
 * The picture: the canvas and its filter, the video chip that paints into a
 * framebuffer of our own, and the animation frame that presents it. A stalled
 * display holds up the picture and not the emulation (issue #885).
 */
export class Display {
    constructor({
        screenCanvas,
        model,
        mode,
        tryGl = true,
        lowLatency = true,
        fakeVideo = false,
        hasVideoNula = false,
        replaceCanvas = false,
        onMissingVideoNula = null,
        onNulaOverComposite,
        onNotice,
        frameSkip = 0,
        crop = null,
        makeCanvas = (canvasEl, filterClass) =>
            tryGl
                ? canvasLib.bestCanvas(canvasEl, filterClass, lowLatency, { replaceElement: replaceCanvas })
                : new canvasLib.Canvas(canvasEl, lowLatency),
    }) {
        this.screenCanvas = screenCanvas;
        this.persistence = {};
        this.fieldMs = 1000 / (model.isAtom ? 60 : 50);
        this.frames = 0;
        this.frameSkip = frameSkip;
        this._frameListeners = new Set();
        // The last whole frame, kept while the debugger paints part of the next over it, and where its displayed area
        // landed, which the chip has moved on from by the time it paints that part.
        this._heldFrame = null;
        this._frameArea = null;
        this.paintMsThisTick = 0;
        this.presentMsMax = 0;
        this.presentScheduled = false;
        this.presented = true;
        this.disposed = false;
        this.onNulaOverComposite = onNulaOverComposite;
        this.onNotice = onNotice;
        this.partialNulaLevels = false;
        this.partialNulaLevelsThisField = false;

        this.filterClass = canvasLib.getFilterForMode(mode);
        // Each mode says how many pixels it wants to draw into. Set this before
        // creating the context, which fixes its initial viewport.
        this._crop = checkedCrop(crop ?? NoCrop, this.filterClass.getDisplayConfig());
        this.sizeCanvasFor(this.filterClass);
        this.canvas = makeCanvas(screenCanvas, this.filterClass);
        this.givenCanvas = screenCanvas;
        this.screenCanvas = this.canvas.element;
        if (!displaysOn.has(this.screenCanvas)) displaysOn.set(this.screenCanvas, new Set());
        displaysOn.get(this.screenCanvas).add(this);
        this.reportAnyFallback(this.filterClass);
        this.filterClass = this.canvas.filterClass;

        // The animation frame asked for at flyback covers paints while the loop
        // is stopped; while it runs, its vsync tick presents.
        this.pendingFrame = {
            minx: 0,
            miny: 0,
            maxx: 0,
            maxy: 0,
            lineBaseEven: 0,
            lineBaseOdd: 0,
            phaseBaseEven: 0,
            phaseBaseOdd: 0,
            lineGrid: new Uint8Array(LineGridRows),
            fields: 1,
            quantiseChroma: false,
            chromaThreshold: model.isMaster ? MasterChromaThreshold : ModelBChromaThreshold,
        };
        this.lastPaintedFieldCount = 0;
        this.fieldsSincePresent = 0;

        const display = this;
        this.video = fakeVideo
            ? model.isAtom
                ? new FakeAtomVideo()
                : new FakeVideo()
            : new Video(
                  model.isMaster,
                  this.canvas.fb32.length,
                  function paint(minx, miny, maxx, maxy, paintedTo) {
                      display.onPaint(this, minx, miny, maxx, maxy, paintedTo);
                  },
                  {
                      isAtom: model.isAtom,
                      hasVideoNula,
                      onMissingVideoNula,
                      onPartialNulaLevelsChanged: (partial) => {
                          display.partialNulaLevels = partial;
                          if (partial) display.partialNulaLevelsThisField = true;
                          display.noteAnyNulaOverComposite();
                      },
                  },
              );
    }

    /**
     * While running fast the skip moves into the video chip, which skips the
     * render as well as the present; the deeper of the chip's skip and any
     * configured frameSkip wins, so the two never multiply together.
     */
    setSpeedy(speedy) {
        const skip = Math.max(SpeedyFrameSkip, this.frameSkip);
        this.video.frameSkipCount = speedy ? (skip % 2 ? skip : skip + 1) : 0;
    }

    /**
     * `paintedTo` is the row the copy stops at; the rows below it keep what the
     * canvas last showed. A paint that gives one is the debugger's and is never
     * skipped.
     */
    onPaint(video, minx, miny, maxx, maxy, paintedTo) {
        const wholeFrame = paintedTo === undefined;
        // The debugger's paint replaces the picture: its beam dot would otherwise
        // outshine the black it moved off and stay, every step leaving another.
        const replacesPicture = video.paintsAfresh || !wholeFrame;
        if (wholeFrame) {
            paintedTo = maxy;
            if (!video.frameSkipCount) {
                this.frames++;
                if (this.frames < this.frameSkip) return;
                this.frames = 0;
            }
        }
        const start = performance.now();
        if (wholeFrame) {
            this._heldFrame = null;
            this._frameArea = Object.freeze(video.displayedArea());
        } else {
            const { lineGrid, ...drawn } = this.pendingFrame;
            this._heldFrame ??= { pixels: this.canvas.fb32.slice(), lineGrid: lineGrid.slice(), drawn };
        }
        this.canvas.fb32.set(video.fb32.subarray(miny * FrameWidth, paintedTo * FrameWidth), miny * FrameWidth);
        this.pendingFrame.lineGrid.set(video.lineGrid.subarray(miny, paintedTo), miny);
        Object.assign(this.pendingFrame, {
            minx,
            miny,
            maxx,
            maxy,
            lineBaseEven: video.lineBaseEven,
            lineBaseOdd: video.lineBaseOdd,
            phaseBaseEven: video.phaseBaseEven,
            phaseBaseOdd: video.phaseBaseOdd,
            quantiseChroma: this.partialNulaLevelsThisField,
        });
        this.partialNulaLevelsThisField = this.partialNulaLevels;
        // How many fields the phosphor has decayed over since the frame the
        // canvas shows: one usually, more under a frame skip or when paints
        // outrun the animation frame, none for a repaint of the same frame, and
        // all of them after a restore, whose picture owes the old one nothing.
        const elapsed = video.fieldCount - this.lastPaintedFieldCount;
        this.fieldsSincePresent = replacesPicture
            ? MaxDecayFields
            : Math.min(MaxDecayFields, this.fieldsSincePresent + elapsed);
        video.paintsAfresh = false;
        this.pendingFrame.fields = this.fieldsSincePresent;
        this.lastPaintedFieldCount = video.fieldCount;
        this.paintMsThisTick += performance.now() - start;
        this._presentSoon();
        if (wholeFrame && this._frameListeners.size) this._tellFrame(video);
    }

    _presentSoon() {
        this.presented = false;
        if (this.presentScheduled) return;
        this.presentScheduled = true;
        window.requestAnimationFrame(() => {
            this.presentScheduled = false;
            this.present();
        });
    }

    /**
     * Calls `callback` with each whole frame painted, as docs/embedding.md's frame hook says.
     * @returns {{ remove: () => void }}
     */
    onFrame(callback) {
        this._frameListeners.add(callback);
        return { remove: () => this._frameListeners.delete(callback) };
    }

    get crop() {
        return this._crop;
    }

    /** Takes these framebuffer pixels off each side from now on, the frame last painted included. */
    set crop(crop) {
        if (this.disposed) return;
        const asked = checkedCrop(crop ?? NoCrop, this.filterClass.getDisplayConfig());
        if (Object.keys(asked).every((side) => asked[side] === this._crop[side])) return;
        this._crop = asked;
        this.sizeCanvasFor(this.filterClass);
        if (!this._hasPainted) return;
        // What glows is where the old crop put it.
        this.pendingFrame.fields = this.fieldsSincePresent = MaxDecayFields;
        this._presentSoon();
    }

    get _hasPainted() {
        return this.pendingFrame.maxx > 0;
    }

    /** The part of the framebuffer the canvas shows. */
    _shown() {
        const { minx, miny, maxx, maxy } = this.pendingFrame;
        const { left, top, right, bottom } = this._crop;
        return { minx: minx + left, miny: miny + top, maxx: maxx - right, maxy: maxy - bottom };
    }

    /** Where a point on the canvas would be on one without the crop, each being fractions of the way across and down. */
    uncroppedPoint({ x, y }) {
        if (!this._hasPainted) return { x, y };
        const shown = this._shown();
        const { minx, miny, maxx, maxy } = this.pendingFrame;
        return {
            x: (shown.minx + x * (shown.maxx - shown.minx) - minx) / (maxx - minx),
            y: (shown.miny + y * (shown.maxy - shown.miny) - miny) / (maxy - miny),
        };
    }

    /** Puts back the last whole frame, if a paint down to the beam is over it. */
    showWholeFrame() {
        if (!this._heldFrame) return;
        const { pixels, lineGrid, drawn } = this._heldFrame;
        this.canvas.fb32.set(pixels);
        this.pendingFrame.lineGrid.set(lineGrid);
        Object.assign(this.pendingFrame, drawn);
        this._heldFrame = null;
        this.pendingFrame.fields = this.fieldsSincePresent = MaxDecayFields;
        this._presentSoon();
    }

    _tellFrame(video) {
        const { minx, miny, maxx, maxy } = this.pendingFrame;
        const frame = {
            pixels: new Uint8ClampedArray(video.fb32.buffer, video.fb32.byteOffset, FrameWidth * FrameHeight * 4),
            width: FrameWidth,
            height: FrameHeight,
            minx,
            miny,
            maxx,
            maxy,
            fieldCount: video.fieldCount,
            displayed: this._frameArea,
        };
        // A hook that throws is the page's error, not the machine's: the chip is part way through its flyback.
        for (const callback of [...this._frameListeners]) {
            try {
                callback(frame);
            } catch (error) {
                reportError(error);
            }
        }
    }

    /**
     * The opaque RGBA pixels of the last whole frame, or with `displayed` the part of the 6845's displayed area of it
     * inside the frame, the whole frame where there is none.
     */
    frameImage({ displayed = false } = {}) {
        const pixels = this._heldFrame?.pixels ?? this.canvas.fb32;
        const { x, y, width, height } = (displayed && insideFrame(this._frameArea)) || WholeFrame;
        const data = new Uint8ClampedArray(width * height * 4);
        const words = new Uint32Array(data.buffer);
        for (let row = 0; row < height; row++) {
            const from = (y + row) * FrameWidth + x;
            words.set(pixels.subarray(from, from + width), row * width);
        }
        for (let i = 0; i < words.length; i++) words[i] |= Opaque;
        return { width, height, data };
    }

    /** A PNG of `frameImage(options)`. */
    async screenshot(options) {
        const { width, height, data } = this.frameImage(options);
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d").putImageData(new ImageData(data, width, height), 0, 0);
        return canvas.convertToBlob({ type: "image/png" });
    }

    present() {
        if (this.presented || this.disposed) return;
        this.presented = true;
        const start = performance.now();
        const { minx, miny, maxx, maxy } = this._shown();
        this.canvas.paint(minx, miny, maxx, maxy, this.pendingFrame);
        this.fieldsSincePresent = 0;
        this.presentMsMax = Math.max(this.presentMsMax, performance.now() - start);
    }

    /**
     * Sets a display's afterglow time in milliseconds, by the name of its
     * setting; it applies while the filter in use is the one that declares that
     * setting, so a fallback gets its own amount, not the amount of the mode
     * that was asked for.
     */
    setPersistence(setting, afterglowMs) {
        this.persistence[setting] = Number.isFinite(afterglowMs)
            ? persistenceFromMs(Math.min(MaxPersistenceMs, Math.max(0, afterglowMs)), this.fieldMs)
            : 0;
        if (setting === this.persistenceSetting()) this.applyPersistence();
    }

    /** The setting that governs the display in use, or nothing where the canvas cannot keep a picture. */
    persistenceSetting() {
        return this.canvas.canPersist ? this.filterClass.getDisplayConfig().persistence?.setting : undefined;
    }

    applyPersistence() {
        const setting = this.persistenceSetting();
        this.canvas.setPersistence(setting === undefined ? 0 : (this.persistence[setting] ?? 0));
    }

    /** The mode is changed from a modal, which stops the emulator, so this repaints itself. */
    setMode(mode) {
        const newFilterClass = canvasLib.getFilterForMode(mode);
        // Everything but the filter is the same whatever the mode: the framebuffer
        // texture, the vertex buffers and fb32 all carry over untouched.
        canvasLib.useBestFilter(this.canvas, newFilterClass);
        this.reportAnyFallback(newFilterClass);
        // Follow the filter we ended up with, not the one we asked for: everything
        // downstream (the monitor picture, the canvas geometry, how large a drawing
        // buffer to ask for) comes from its display config.
        this.filterClass = this.canvas.filterClass;
        // Back to the mode's own size, undoing any scaling the last one asked for.
        this.sizeCanvasFor(this.filterClass);
        this.applyPersistence();
        this.noteAnyNulaOverComposite();
        // The new mode's picture replaces the old one's, not glows through it.
        this.fieldsSincePresent = MaxDecayFields;
        this.video.paint();
    }

    /** Tells `onNulaOverComposite` when the TV picture shows NuLA levels its chroma can only guess at. */
    noteAnyNulaOverComposite() {
        if (this.partialNulaLevels && this.filterClass === PALCompositeFilter) this.onNulaOverComposite?.();
    }

    sizeCanvasFor(filterClass) {
        const { canvasWidth, canvasHeight } = filterClass.getDisplayConfig();
        const { left, top, right, bottom } = this._crop;
        const width = canvasWidth - left - right;
        const height = canvasHeight - top - bottom;
        if (this.screenCanvas.width === width && this.screenCanvas.height === height) return;
        this.screenCanvas.width = width;
        this.screenCanvas.height = height;
    }

    // Test which filter is actually in use, not merely whether we got WebGL: a
    // filter can decline a context that works perfectly well for other modes, in
    // which case we are quietly left with an unfiltered display.
    reportAnyFallback(filterClass) {
        if (this.canvas.filterClass === filterClass) return;
        const reason = this.canvas.fallbackReason ? ` (${this.canvas.fallbackReason})` : "";
        const { name } = filterClass.getDisplayConfig();
        this.onNotice({
            message: `${name} is not available on this device, so the standard display is in use${reason}.`,
            title: "Display",
            quietKey: "quietDisplayFallback",
        });
    }

    /**
     * Releases the canvas's GL objects and puts back the canvas it was given, so another display can be built on it,
     * or leaves that to the one already on the copy; the context stays, as an element only ever hands out the one.
     * Nothing is presented after.
     */
    dispose() {
        this.disposed = true;
        this._frameListeners.clear();
        this.canvas.dispose();
        const displays = displaysOn.get(this.screenCanvas);
        displays.delete(this);
        if (this.screenCanvas === this.givenCanvas) return;
        const [next] = displays;
        if (next) next.givenCanvas = this.givenCanvas;
        else this.screenCanvas.replaceWith(this.givenCanvas);
    }

    /** This tick's time spent copying frames out of the emulator, and start counting afresh. */
    takePaintMs() {
        const ms = this.paintMsThisTick;
        this.paintMsThisTick = 0;
        return ms;
    }

    /** The longest present since last asked, and start counting afresh. */
    takePresentMs() {
        const ms = this.presentMsMax;
        this.presentMsMax = 0;
        return ms;
    }
}
