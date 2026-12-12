// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { GlCanvas, Canvas, bestCanvas, DisplayMode, getFilterForMode, useBestFilter } from "../../src/web/canvas.js";
import PAL_FRAG_SHADER from "../../src/video-filters/shaders/pal-composite.frag.glsl?raw";
import { PassthroughFilter } from "../../src/video-filters/passthrough-filter.js";
import { PALCompositeFilter } from "../../src/video-filters/pal-composite.js";
import { XbrFilter } from "../../src/video-filters/xbr-filter.js";

// A canvas element hands out a WebGL context once and returns that same context
// for every later request, so anything created through it stays resident until
// it is deleted, whatever happens to the JS objects holding it. The framebuffer
// texture alone is 1024x1024 RGBA.

/**
 * A WebGL context that records the objects created and deleted through it.
 * Everything except create/delete is a no-op, but the names have to be present:
 * `makeDebugContext` wraps the context by enumerating it.
 */
function recordingGl() {
    const live = new Set();
    let nextId = 0;
    const gl = { live };

    // Constants: any stable value will do, since we only pass them back in.
    for (const [index, name] of (
        "TEXTURE_2D ARRAY_BUFFER RGBA UNSIGNED_BYTE FLOAT STATIC_DRAW DYNAMIC_DRAW " +
        "CLAMP_TO_EDGE LINEAR NEAREST TEXTURE_WRAP_S TEXTURE_WRAP_T TEXTURE_MAG_FILTER TEXTURE_MIN_FILTER " +
        "UNPACK_ALIGNMENT VERTEX_SHADER FRAGMENT_SHADER COMPILE_STATUS LINK_STATUS TEXTURE0 TEXTURE1 " +
        "TRIANGLE_STRIP HIGH_FLOAT BLEND CONSTANT_ALPHA ONE FUNC_REVERSE_SUBTRACT MAX_EXT FRAMEBUFFER COLOR_ATTACHMENT0"
    )
        .split(" ")
        .entries())
        gl[name] = index + 1;
    gl.NO_ERROR = 0;

    for (const kind of ["Texture", "Buffer", "Program", "Shader", "Framebuffer"]) {
        gl[`create${kind}`] = () => {
            const object = { kind, id: nextId++ };
            live.add(object);
            return object;
        };
        gl[`delete${kind}`] = (object) => {
            if (object === null) return; // WebGL ignores this; a double delete would not be.
            expect(live.has(object), `deleted a ${object.kind} that was not live`).toBe(true);
            live.delete(object);
        };
    }

    // Queries the canvas and filters make on the way up.
    Object.assign(gl, {
        getError: () => 0,
        getShaderParameter: () => true,
        getProgramParameter: () => true,
        getShaderInfoLog: () => "",
        getProgramInfoLog: () => "",
        getAttribLocation: () => 0,
        getUniformLocation: () => ({}),
        getShaderPrecisionFormat: () => ({ precision: 23 }),
        getExtension: (name) => (name === "EXT_blend_minmax" ? { MAX_EXT: gl.MAX_EXT } : null),
    });

    for (const name of (
        "shaderSource compileShader attachShader linkProgram useProgram depthMask viewport " +
        "bindTexture bindBuffer bufferData texImage2D texSubImage2D texParameteri pixelStorei activeTexture " +
        "enableVertexAttribArray disableVertexAttribArray vertexAttribPointer drawArrays uniform1i uniform1f uniform2f " +
        "enable disable blendEquation blendColor blendFunc bindFramebuffer framebufferTexture2D"
    ).split(" "))
        gl[name] = () => {};

    return gl;
}

/** A canvas element that hands out the same context however often it is asked. */
function fakeCanvasElement(gl) {
    return {
        width: 896,
        height: 600,
        getContext: (kind) => (kind === "2d" ? null : gl),
    };
}

/** Has `gl` record each call to the methods `names`, as [name, ...args]. */
function recordCalls(gl, names) {
    const calls = [];
    for (const name of names) gl[name] = (...args) => calls.push([name, ...args]);
    return calls;
}

/** Make `gl` reject one particular shader, as a device without the features for it would. */
function failToCompile(gl, shaderSource) {
    const sources = new Map();
    gl.shaderSource = (shader, source) => sources.set(shader, source);
    gl.getShaderParameter = (shader) => sources.get(shader) !== shaderSource;
}

describe("display modes", () => {
    it.each([
        [DisplayMode.rgb, PassthroughFilter],
        [DisplayMode.pal, PALCompositeFilter],
        [DisplayMode.xbr, XbrFilter],
    ])("draws %s with its own filter", (mode, filter) => {
        expect(getFilterForMode(mode)).toBe(filter);
    });

    it("knows no other mode", () => {
        expect(() => getFilterForMode("sepia")).toThrow("Unknown display mode: sepia");
    });
});

describe("GlCanvas", () => {
    const filters = [
        ["passthrough", PassthroughFilter],
        ["PAL composite", PALCompositeFilter],
        // xBR owns a second texture, so it is the one most likely to be missed.
        ["xBR", XbrFilter],
    ];

    it("says it renders with WebGL", () => {
        expect(new GlCanvas(fakeCanvasElement(recordingGl()), PassthroughFilter).renderer).toBe("webgl");
    });

    it.each(filters)("releases everything it created when disposed (%s)", (_name, filterClass) => {
        const gl = recordingGl();
        const canvas = new GlCanvas(fakeCanvasElement(gl), filterClass);
        expect(gl.live.size).toBeGreaterThan(0);

        canvas.dispose();
        expect([...gl.live]).toEqual([]);
    });

    it.each(filters)("releases what it created when the filter will not build (%s)", (_name, filterClass) => {
        const gl = recordingGl();
        gl.getProgramParameter = () => false;

        expect(() => new GlCanvas(fakeCanvasElement(gl), filterClass)).toThrow(/Failed to link/);
        expect([...gl.live]).toEqual([]);
    });

    it("does not accumulate objects over repeated display mode switches", () => {
        // Filters own different numbers of objects (xBR has a second texture),
        // so the invariant is that returning to a filter returns to its own
        // count, not that every count is the same.
        const gl = recordingGl();
        const element = fakeCanvasElement(gl);

        // What each filter owns when freshly built and alone, so every
        // assertion in the loop below compares against a known number rather
        // than against whatever the first visit happened to produce.
        const expected = new Map();
        for (const [, filterClass] of filters) {
            const only = new GlCanvas(element, filterClass);
            expected.set(filterClass, gl.live.size);
            only.dispose();
        }

        const canvas = new GlCanvas(element, filters[0][1]);
        for (let switches = 1; switches <= 3 * filters.length; ++switches) {
            const [name, filterClass] = filters[switches % filters.length];
            canvas.setFilter(filterClass);
            expect(gl.live.size, `after switching to ${name}`).toBe(expected.get(filterClass));
        }
    });

    it("keeps its framebuffer and vertex buffers when the filter changes", () => {
        const gl = recordingGl();
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        const fb32 = canvas.fb32;
        const kept = [...gl.live].filter((object) => object.kind !== "Program");
        expect(kept.length).toBeGreaterThan(0);

        canvas.setFilter(PALCompositeFilter);

        expect(canvas.filterClass).toBe(PALCompositeFilter);
        expect([...gl.live]).toEqual(expect.arrayContaining(kept));
        expect(canvas.fb32).toBe(fb32);
    });

    it("frees everything it made when one of its own programs will not build", () => {
        const gl = recordingGl();
        const sources = new Map();
        gl.shaderSource = (shader, source) => sources.set(shader, source);
        gl.getShaderParameter = (shader) => !sources.get(shader)?.includes("uPhosphor");
        expect(() => new GlCanvas(fakeCanvasElement(gl), PassthroughFilter)).toThrow(/phosphor copy/);
        expect(gl.live.size).toBe(0);
    });

    it("hands the filter the plain context", () => {
        const gl = recordingGl();
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        expect(canvas.filter.gl).toBe(gl);
    });

    const invalidOperation = 0x0502;
    const invalidValue = 0x0501;

    /** Makes `gl.getError` hand out `codes` once each, in order, the way GL keeps one flag per code. */
    function pendingErrors(gl, codes) {
        const queue = [...codes];
        gl.getError = () => queue.shift() ?? 0;
    }

    /** Only xBR asks about shader precision as it is built, so the error lands in its setup. */
    function xbrSetupRaises(gl, codes) {
        gl.getShaderPrecisionFormat = () => {
            pendingErrors(gl, codes);
            return { precision: 23 };
        };
    }

    it("refuses a filter whose setup raised GL errors, and frees what it made, however many codes", () => {
        const gl = recordingGl();
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        const before = new Set(gl.live);
        xbrSetupRaises(gl, [invalidOperation, invalidValue]);
        expect(() => canvas.setFilter(XbrFilter)).toThrow(/failed to set up/);
        expect(canvas.filterClass).toBe(PassthroughFilter);
        expect(gl.live).toEqual(before);
        // Both codes were read, so nothing is left to be blamed on the next checked call.
        expect(gl.getError()).toBe(0);
    });

    it("goes back to the filter it has, program and all, after refusing one that made itself current", () => {
        const gl = recordingGl();
        const programs = [];
        gl.useProgram = (program) => programs.push(program);
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        const kept = canvas.filter;
        xbrSetupRaises(gl, [invalidOperation]);
        expect(() => canvas.setFilter(XbrFilter)).toThrow(/failed to set up/);
        expect(canvas.filter).toBe(kept);
        expect(programs.at(-1)).toBe(kept.program);
    });

    it("does not blame a filter for an error a frame left pending before it was built", () => {
        const gl = recordingGl();
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        pendingErrors(gl, [invalidOperation]);
        canvas.setFilter(XbrFilter);
        expect(canvas.filterClass).toBe(XbrFilter);
    });

    it("gives up the whole canvas when the first filter's setup raises a GL error", () => {
        const gl = recordingGl();
        xbrSetupRaises(gl, [invalidOperation]);
        expect(() => new GlCanvas(fakeCanvasElement(gl), XbrFilter)).toThrow(/failed to set up/);
        expect(gl.live.size).toBe(0);
    });

    it("goes on drawing with the filter it has when a new one will not build", () => {
        const gl = recordingGl();
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        const live = gl.live.size;
        gl.getProgramParameter = () => false;

        expect(() => canvas.setFilter(PALCompositeFilter)).toThrow(/Failed to link/);
        expect(canvas.filterClass).toBe(PassthroughFilter);
        expect(gl.live.size).toBe(live);
    });

    it("frees its shaders as soon as they are linked", () => {
        // The program keeps them alive; holding a second reference here would
        // mean deleting the program never released them.
        const gl = recordingGl();
        new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        expect([...gl.live].filter((object) => object.kind === "Shader")).toEqual([]);
    });

    it.each(filters)("releases its shaders when one will not compile (%s)", (_name, filterClass) => {
        const gl = recordingGl();
        let compiles = 0;
        gl.getShaderParameter = () => ++compiles < 2;

        expect(() => new filterClass(gl)).toThrow(/compil/i);
        expect([...gl.live]).toEqual([]);
    });

    it.each(filters)("releases its program and shaders when linking fails (%s)", (_name, filterClass) => {
        const gl = recordingGl();
        gl.getProgramParameter = () => false;

        expect(() => new filterClass(gl)).toThrow(/Failed to link/);
        expect([...gl.live]).toEqual([]);
    });
});

describe("low latency canvas", () => {
    /** Records the attributes each context was asked for. */
    function attributeRecordingElement(gl) {
        const asked = [];
        return {
            asked,
            width: 896,
            height: 600,
            getContext: (kind, attrs) => {
                asked.push(attrs);
                return kind === "2d" ? null : gl;
            },
        };
    }

    it.each([
        ["by default", (element) => new GlCanvas(element, PassthroughFilter), true],
        ["not when turned off", (element) => new GlCanvas(element, PassthroughFilter, false), false],
        ["not when turned off through bestCanvas", (element) => bestCanvas(element, PassthroughFilter, false), false],
    ])("asks for a desynchronized context %s, and always keeps the drawing buffer it needs", (_, make, desync) => {
        const element = attributeRecordingElement(recordingGl());

        make(element);

        expect(element.asked[0]).toMatchObject({ desynchronized: desync, preserveDrawingBuffer: true });
    });
});

describe("phosphor persistence", () => {
    const frame = { lineGrid: new Uint8Array(0), lineBaseEven: 0, lineBaseOdd: 0, phaseBaseEven: 0, phaseBaseOdd: 0 };

    it.each([
        [57, 582, 52, 587],
        [1, 625, 0, 630],
    ])(
        "uploads the rows around %i to %i that xBR, the filter that reads furthest, does: %i to %i",
        (miny, maxy, firstRow, endRow) => {
            const gl = recordingGl();
            const calls = recordCalls(gl, ["texSubImage2D"]);
            const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
            calls.length = 0;
            canvas.paint(0, miny, 1024, maxy, frame);
            const [, , , , y, , rows] = calls[0];
            expect([y, y + rows, calls[0].at(-1).length]).toEqual([firstRow, endRow, rows * 1024 * 4]);
        },
    );

    it("decays the old picture off screen, keeps the brighter of it and the frame, then shows it; with none, just draws", () => {
        const gl = recordingGl();
        const calls = recordCalls(gl, [
            "enable",
            "disable",
            "blendEquation",
            "blendColor",
            "blendFunc",
            "drawArrays",
            "bindFramebuffer",
            "useProgram",
        ]);
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        const draw = ["drawArrays", gl.TRIANGLE_STRIP, 0, 4];
        calls.length = 0;

        canvas.setPersistence(0.6);
        expect(calls).toEqual([]);
        canvas.paint(0, 0, 1024, 625, frame);
        expect(calls).toEqual([
            ["bindFramebuffer", gl.FRAMEBUFFER, canvas.phosphorFramebuffer],
            ["useProgram", canvas.decayProgram],
            ["enable", gl.BLEND],
            ["blendEquation", gl.FUNC_REVERSE_SUBTRACT],
            ["blendFunc", gl.ONE, gl.CONSTANT_ALPHA],
            ["blendColor", 0, 0, 0, 0.6],
            draw,
            ["useProgram", canvas.filter.program],
            ["enable", gl.BLEND],
            ["blendEquation", gl.MAX_EXT],
            ["blendFunc", gl.ONE, gl.ONE],
            draw,
            ["bindFramebuffer", gl.FRAMEBUFFER, null],
            ["useProgram", canvas.copyProgram],
            ["disable", gl.BLEND],
            draw,
            ["useProgram", canvas.filter.program],
        ]);

        calls.length = 0;
        canvas.setPersistence(0);
        canvas.paint(0, 0, 1024, 625, frame);
        expect(calls).toEqual([["disable", gl.BLEND], draw]);
    });

    it("binds the phosphor to its unit before the copy, whatever a filter left there", () => {
        const gl = recordingGl();
        const calls = recordCalls(gl, ["activeTexture", "bindTexture", "drawArrays"]);
        // xBR puts its line grid on that unit as it draws.
        const canvas = new GlCanvas(fakeCanvasElement(gl), XbrFilter);
        canvas.setPersistence(0.6);
        calls.length = 0;
        canvas.paint(0, 0, 1024, 625, frame);
        const copyDraw = calls.length - 1;
        expect(calls[copyDraw]).toEqual(["drawArrays", gl.TRIANGLE_STRIP, 0, 4]);
        expect(calls.slice(copyDraw - 3, copyDraw)).toEqual([
            ["activeTexture", gl.TEXTURE1],
            ["bindTexture", gl.TEXTURE_2D, canvas.phosphorTexture],
            ["activeTexture", gl.TEXTURE0],
        ]);
    });

    it("samples the phosphor linearly, so an edge rounding error blends rather than skips a row", () => {
        const gl = recordingGl();
        const filters = new Map();
        gl.bindTexture = (target, texture) => (gl.bound = texture);
        gl.texParameteri = (target, name, value) => filters.set(`${gl.bound?.id}:${name}`, value);
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        expect(filters.get(`${canvas.phosphorTexture.id}:${gl.TEXTURE_MAG_FILTER}`)).toBe(gl.LINEAR);
        expect(filters.get(`${canvas.phosphorTexture.id}:${gl.TEXTURE_MIN_FILTER}`)).toBe(gl.LINEAR);
    });

    it("starts the phosphor black again when afterglow is turned back on, not from what it last held", () => {
        const gl = recordingGl();
        const sizes = [];
        gl.texImage2D = (target, level, format, width, height) => sizes.push([width, height]);
        gl.drawingBufferWidth = 896;
        gl.drawingBufferHeight = 600;
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        canvas.setPersistence(0.6);
        sizes.length = 0;
        canvas.paint(0, 0, 1024, 625, frame);
        canvas.setPersistence(0);
        canvas.paint(0, 0, 1024, 625, frame);
        expect(sizes).toEqual([[896, 600]]);
        canvas.setPersistence(0.6);
        canvas.paint(0, 0, 1024, 625, frame);
        expect(sizes).toEqual([
            [896, 600],
            [896, 600],
        ]);
    });

    it("sizes the phosphor to the drawing buffer, again when that changes", () => {
        const gl = recordingGl();
        const sizes = [];
        gl.texImage2D = (target, level, format, width, height) => sizes.push([width, height]);
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        canvas.setPersistence(0.6);
        sizes.length = 0;
        gl.drawingBufferWidth = 896;
        gl.drawingBufferHeight = 600;
        canvas.paint(0, 0, 1024, 625, frame);
        canvas.paint(0, 0, 1024, 625, frame);
        expect(sizes).toEqual([[896, 600]]);
        gl.drawingBufferWidth = 1792;
        gl.drawingBufferHeight = 1200;
        canvas.paint(0, 0, 1024, 625, frame);
        expect(sizes).toEqual([
            [896, 600],
            [1792, 1200],
        ]);
    });

    it("decays over every field since the frame last shown, and not at all for the same frame again", () => {
        const gl = recordingGl();
        const calls = recordCalls(gl, ["blendColor", "drawArrays"]);
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        canvas.setPersistence(0.5);
        calls.length = 0;
        canvas.paint(0, 0, 1024, 625, { ...frame, fields: 3 });
        expect(calls[0]).toEqual(["blendColor", 0, 0, 0, 0.125]);
        calls.length = 0;
        canvas.paint(0, 0, 1024, 625, { ...frame, fields: 0 });
        expect(calls).toEqual([
            ["drawArrays", gl.TRIANGLE_STRIP, 0, 4],
            ["drawArrays", gl.TRIANGLE_STRIP, 0, 4],
        ]);
    });

    it("shows each frame plain when the driver cannot keep the brighter of two colours", () => {
        const gl = recordingGl();
        gl.getExtension = () => null;
        const calls = recordCalls(gl, ["enable", "disable", "drawArrays"]);
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        canvas.setPersistence(0.6);
        canvas.paint(0, 0, 1024, 625, frame);
        expect(calls).toEqual([
            ["disable", gl.BLEND],
            ["drawArrays", gl.TRIANGLE_STRIP, 0, 4],
        ]);
    });
});

describe("falling back to passthrough", () => {
    it.each([
        [
            "bestCanvas",
            (gl) => {
                failToCompile(gl, PAL_FRAG_SHADER);
                return bestCanvas(fakeCanvasElement(gl), PALCompositeFilter);
            },
        ],
        [
            "useBestFilter",
            (gl) => {
                const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
                failToCompile(gl, PAL_FRAG_SHADER);
                useBestFilter(canvas, PALCompositeFilter);
                return canvas;
            },
        ],
    ])("falls back to the passthrough filter through %s when the one asked for will not build", (_, make) => {
        const canvas = make(recordingGl());

        expect(canvas.filterClass).toBe(PassthroughFilter);
        expect(canvas.fallbackReason).toMatch(/Failed to compile PAL composite/);
    });

    it("forgets a previous fallback once a filter builds", () => {
        const gl = recordingGl();
        const canvas = new GlCanvas(fakeCanvasElement(gl), PassthroughFilter);
        failToCompile(gl, PAL_FRAG_SHADER);
        useBestFilter(canvas, PALCompositeFilter);

        useBestFilter(canvas, XbrFilter);

        expect(canvas.filterClass).toBe(XbrFilter);
        expect(canvas.fallbackReason).toBeUndefined();
    });

    it("leaves a 2D canvas unfiltered, saying why", () => {
        // Not a constructed one: it wants a document to build its back buffer.
        const canvas = Object.create(Canvas.prototype);

        useBestFilter(canvas, PALCompositeFilter);

        expect(canvas.filterClass).toBe(PassthroughFilter);
        expect(canvas.fallbackReason).toMatch(/WebGL/);
    });
});

describe("Canvas", () => {
    function fake2dContext() {
        return {
            globalAlpha: 1,
            fillStyle: "",
            fillRect: () => {},
            createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
            putImageData: () => {},
            drawImage: vi.fn(),
        };
    }

    it("says it renders with a 2D canvas", () => {
        const backing = { getContext: () => fake2dContext() };
        vi.spyOn(document, "createElement").mockReturnValue(backing);
        try {
            expect(new Canvas({ getContext: () => fake2dContext() }).renderer).toBe("canvas2d");
        } finally {
            vi.restoreAllMocks();
        }
    });

    it("washes the old picture down by the decay and keeps the brighter of it and the frame off screen, then shows it", () => {
        const calls = [];
        const recording = (name) => {
            const ctx = fake2dContext();
            ctx.fillRect = (...args) =>
                calls.push([name, "fillRect", ctx.globalCompositeOperation, ctx.globalAlpha, ...args]);
            ctx.drawImage = (source) =>
                calls.push([name, "drawImage", ctx.globalCompositeOperation, ctx.globalAlpha, source]);
            return ctx;
        };
        const screen = recording("screen");
        const backBuffer = { getContext: () => fake2dContext() };
        const phosphor = { width: 0, height: 0, getContext: () => recording("phosphor") };
        const createElement = vi
            .spyOn(document, "createElement")
            .mockReturnValueOnce(backBuffer)
            .mockReturnValueOnce(phosphor);
        try {
            const canvas = new Canvas({
                width: 896,
                height: 600,
                getContext: (kind) => (kind === "2d" ? screen : null),
            });
            calls.length = 0;
            canvas.setPersistence(0.6);
            canvas.paint(0, 0, 1024, 625, {});
            expect(calls).toEqual([
                ["phosphor", "fillRect", "source-over", expect.closeTo(0.4, 5), 0, 0, 896, 600],
                ["phosphor", "drawImage", "lighten", 1, backBuffer],
                ["screen", "drawImage", "source-over", 1, phosphor],
            ]);
            expect([phosphor.width, phosphor.height]).toEqual([896, 600]);
            calls.length = 0;
            canvas.paint(0, 0, 1024, 625, { fields: 2 });
            expect(calls[0]).toEqual(["phosphor", "fillRect", "source-over", expect.closeTo(0.64, 5), 0, 0, 896, 600]);
            calls.length = 0;
            canvas.setPersistence(0);
            canvas.paint(0, 0, 1024, 625, {});
            expect(calls).toEqual([["screen", "drawImage", "source-over", 1, backBuffer]]);
            // Turned back on, the phosphor starts again rather than showing what it last held.
            canvas.setPersistence(0.6);
            expect(phosphor.width).toBe(0);
            canvas.paint(0, 0, 1024, 625, {});
            expect([phosphor.width, phosphor.height]).toEqual([896, 600]);
        } finally {
            createElement.mockRestore();
        }
    });

    describe("as bestCanvas's last resort", () => {
        const element = (spent) => ({
            getContext: (kind) => (kind === "2d" ? (spent ? null : fake2dContext()) : null),
            cloneNode: () => ({ getContext: (kind) => (kind === "2d" ? fake2dContext() : null) }),
            replaceWith: vi.fn(),
        });

        it.each([
            ["WebGL is unavailable", "draws on the element", false, false, "same"],
            ["WebGL is unavailable, replacement allowed", "draws on the element", false, true, "same"],
            ["the element is spent", "throws", true, false, "throws"],
            ["the element is spent, replacement allowed", "draws on a copy", true, true, "copy"],
        ])("when %s, %s", (_, __, spent, replaceElement, outcome) => {
            vi.spyOn(document, "createElement").mockImplementation(() => ({ getContext: () => fake2dContext() }));
            try {
                const el = element(spent);
                const make = () => bestCanvas(el, PassthroughFilter, true, { replaceElement });
                if (outcome === "throws") {
                    expect(make).toThrow(/2D context/);
                    expect(el.replaceWith).not.toHaveBeenCalled();
                    return;
                }
                const canvas = make();
                expect(canvas.renderer).toBe("canvas2d");
                expect(canvas.element === el).toBe(outcome === "same");
                expect(el.replaceWith).toHaveBeenCalledTimes(outcome === "copy" ? 1 : 0);
            } finally {
                vi.restoreAllMocks();
            }
        });
    });

    it("can be disposed even though it owns no GL objects", () => {
        // Callers should not have to know which sort of canvas they have.
        const backing = { width: 1024, height: 625, getContext: () => null };
        expect(() => new Canvas(backing)).toThrow(/2D context/);
        expect(Canvas.prototype.dispose).toBeTypeOf("function");
        expect(() => Canvas.prototype.dispose.call({})).not.toThrow();
    });
});

describe("two canvases on one element", () => {
    const frame = { lineGrid: new Uint8Array(0), lineBaseEven: 0, lineBaseOdd: 0, phaseBaseEven: 0, phaseBaseOdd: 0 };
    const bindings = ["bindFramebuffer", "bindTexture", "useProgram"];

    it.each([
        ["nothing", () => {}, false],
        ["another canvas built", (element) => new GlCanvas(element, PassthroughFilter), true],
        [
            "another canvas that failed to build",
            (element, gl) => {
                const sources = new Map();
                gl.shaderSource = (shader, source) => sources.set(shader, source);
                gl.getShaderParameter = (shader) => !sources.get(shader)?.includes("uPhosphor");
                expect(() => new GlCanvas(element, PassthroughFilter)).toThrow(/phosphor copy/);
            },
            true,
        ],
        ["another canvas built and disposed", (element) => new GlCanvas(element, PassthroughFilter).dispose(), true],
        [
            "another canvas setting a filter after this one painted",
            (element, gl, first) => {
                const second = new GlCanvas(element, PassthroughFilter);
                first.paint(0, 0, 1024, 625, frame);
                second.setFilter(PassthroughFilter);
            },
            true,
        ],
    ])("paints after %s, binding its own state again only if another canvas changed it", (_, between, rebinds) => {
        const gl = recordingGl();
        const element = fakeCanvasElement(gl);
        const first = new GlCanvas(element, PassthroughFilter);
        first.paint(0, 0, 1024, 625, frame);
        between(element, gl, first);
        const calls = recordCalls(gl, bindings);

        first.paint(0, 0, 1024, 625, frame);

        const own = [
            ["bindFramebuffer", gl.FRAMEBUFFER, null],
            ["bindTexture", gl.TEXTURE_2D, first.texture],
            ["useProgram", first.filter.program],
        ];
        expect(calls).toEqual(rebinds ? own : []);
    });

    it("leaves the picture of a 2D canvas already drawing on the element as it was", () => {
        const fillRect = vi.fn();
        const context = {
            fillRect,
            createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        };
        vi.spyOn(document, "createElement").mockReturnValue({ getContext: () => context });
        try {
            const element = { getContext: () => context };
            new Canvas(element);
            new Canvas(element);
            expect(fillRect).not.toHaveBeenCalled();
        } finally {
            vi.restoreAllMocks();
        }
    });
});
