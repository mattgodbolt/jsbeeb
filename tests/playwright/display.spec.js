// The display on a real WebGL context, which jsdom has none of: served from the source by a dev server of its own,
// not the built page.

import { expect, test } from "@playwright/test";
import { createServer } from "vite";

import { chromeArgs } from "../../tools/chrome-gl.js";
import { RepoRoot } from "../helpers/repo-files.js";

let server;
let origin;

// Headless Chrome on a GPU can refuse the app's GL context; the software renderer, which CI uses, gives one.
test.use({ launchOptions: { args: chromeArgs("software") } });

test.beforeAll(async () => {
    server = await createServer({
        configFile: false,
        root: RepoRoot,
        logLevel: "silent",
        appType: "custom",
        server: { host: "127.0.0.1", port: 0, hmr: false, ws: false },
    });
    await server.listen();
    origin = server.resolvedUrls.local[0];
});

test.afterAll(() => server?.close());

test("a display built, disposed and built again on one canvas keeps that canvas and draws on it with WebGL", async ({
    page,
}) => {
    await page.route(`${origin}blank`, (route) =>
        route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }),
    );
    await page.goto(`${origin}blank`);

    const result = await page.evaluate(async () => {
        const { Display } = await import("/src/web/display.js");
        const { findModel } = await import("/src/models.js");
        const { LineGridRows } = await import("/src/video-filters/pixel-grid.js");
        const width = 1024;
        const height = 625;
        const opaqueGreen = 0xff00ff00;
        const canvas = document.body.appendChild(document.createElement("canvas"));
        const build = () =>
            new Display({ screenCanvas: canvas, model: findModel("B-DFS1.2"), mode: "rgb", onNotice: () => {} });

        const first = build();
        const firstRenderer = first.canvas.renderer;
        first.dispose();
        const second = build();
        const green = {
            fb32: new Uint32Array(width * height).fill(opaqueGreen),
            lineGrid: new Uint8Array(LineGridRows),
            fieldCount: 1,
            lineBaseEven: 0,
            lineBaseOdd: 0,
            phaseBaseEven: 0,
            phaseBaseOdd: 0,
            displayedArea: () => null,
        };
        second.onPaint(green, 0, 0, width, height);
        second.present();

        const gl = canvas.getContext("webgl");
        const pixel = new Uint8Array(4);
        gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return {
            renderers: [firstRenderer, second.canvas.renderer],
            keptCanvas: second.screenCanvas === canvas && canvas.isConnected,
            pixel: [...pixel],
        };
    });

    expect(result).toEqual({ renderers: ["webgl", "webgl"], keptCanvas: true, pixel: [0, 255, 0, 255] });
});

test("a screenshot is a PNG of the last whole frame, and of its displayed area", async ({ page }) => {
    await page.route(`${origin}blank`, (route) =>
        route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }),
    );
    await page.goto(`${origin}blank`);

    const result = await page.evaluate(async () => {
        const { Display } = await import("/src/web/display.js");
        const { findModel } = await import("/src/models.js");
        const { LineGridRows } = await import("/src/video-filters/pixel-grid.js");
        const width = 1024;
        const height = 625;
        const area = { x: 80, y: 12, width: 640, height: 512, teletext: false };
        const canvas = document.body.appendChild(document.createElement("canvas"));
        const display = new Display({
            screenCanvas: canvas,
            model: findModel("B-DFS1.2"),
            mode: "rgb",
            onNotice: () => {},
        });
        const frame = {
            fb32: new Uint32Array(width * height).fill(0xff00ff00),
            lineGrid: new Uint8Array(LineGridRows),
            fieldCount: 1,
            lineBaseEven: 0,
            lineBaseOdd: 0,
            phaseBaseEven: 0,
            phaseBaseOdd: 0,
            displayedArea: () => area,
        };
        frame.fb32[area.y * width + area.x] = 0xffff0000;
        display.onPaint(frame, 0, 0, width, height);
        const decoded = async (options) => {
            const blob = await display.screenshot(options);
            const bitmap = await createImageBitmap(blob);
            const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
            context.drawImage(bitmap, 0, 0);
            return [blob.type, bitmap.width, bitmap.height, [...context.getImageData(0, 0, 1, 1).data]];
        };
        return [await decoded(), await decoded({ displayed: true })];
    });

    expect(result).toEqual([
        ["image/png", 1024, 625, [0, 255, 0, 255]],
        ["image/png", 640, 512, [0, 0, 255, 255]],
    ]);
});

test("a createBeeb that rejects leaves the machine already on the canvas drawing", async ({ page }) => {
    test.setTimeout(60_000);
    await page.route(`${origin}blank`, (route) =>
        route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }),
    );
    await page.goto(`${origin}blank`);

    const result = await page.evaluate(async () => {
        const { createBeeb } = await import("/src/web/create-beeb.js");
        const canvas = document.body.appendChild(document.createElement("canvas"));
        const until = async (condition) => {
            while (!condition()) await new Promise((resolve) => setTimeout(resolve, 50));
        };
        const screenText = ({ processor }) =>
            String.fromCharCode(...Array.from({ length: 0x400 }, (_, i) => processor.readmem(0x7c00 + i)));
        const redPixels = () => {
            const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d");
            copy.drawImage(canvas, 0, 0);
            const { data } = copy.getImageData(0, 0, canvas.width, canvas.height);
            let red = 0;
            for (let i = 0; i < data.length; i += 4) if (data[i] > 160 && data[i + 1] < 60 && data[i + 2] < 60) red++;
            return red;
        };

        const first = await createBeeb({ canvas });
        await until(() => screenText(first).includes(">"));
        const refused = await createBeeb({ canvas, fittings: { extraRoms: ["roms/not-there.rom"] } }).then(
            () => "it resolved",
            (error) => error.message,
        );
        await first.keyboard.type("MODE 2\nCOLOUR 129\nCLS\n");
        const mostlyRed = () => redPixels() > (canvas.width * canvas.height) / 2;
        const giveUpAt = performance.now() + 10_000;
        await until(() => mostlyRed() || performance.now() > giveUpAt);
        const red = mostlyRed();
        first.destroy();
        return { refused, red };
    });

    expect(result).toEqual({ refused: expect.stringContaining("roms/not-there.rom"), red: true });
});
