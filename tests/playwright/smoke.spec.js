// What only the built page in a real browser can show: main.js constructing
// everything against the built bundle, Bootstrap layout at real widths, a
// real keystroke, WebGL and WebAudio. Each test gets a page of its own.
//
//   npm run test:e2e                        build, then run every check in the system Chrome
//   npx playwright test --project chrome    the same without the build
//   npx playwright test --project chromium  the browser Playwright ships (npx playwright install chromium)
//   npx playwright test -g settings         checks whose name matches
//   npx playwright show-trace test-results/**/trace.zip
//
// BASE_URL=http://localhost:5173/ points a run at a server that is already up.

import { readFileSync } from "node:fs";
import { createServer } from "node:http";

import { expect, test } from "./fixtures.js";

const OneRowWidth = 4000;
const ShaderCompileBudgetMs = 30000;
// The bar expands at Bootstrap's lg breakpoint, 992px.
const LaptopWidths = [993, 1024, 1280, 1400, 1440, 1512, 1536, 1600];
// The short one is under the 1200x700 that hides the bar's headers, which leaves two lines.
const LightsBarViewports = [
    { width: 1400, height: 900, lines: 3 },
    { width: 390, height: 900, lines: 3 },
    { width: 1100, height: 650, lines: 2 },
];
// Chrome floors half an odd leading, so text in one font can sit half a pixel off a line it shares with another,
// which rounding the centres can make a whole one.
const LineCentreSlackPx = 1;
const Oswrch = 0xffee;
const BasicOswrchCall = 0x8e33;
const Unnamed = 0x3000;
const Osbyte157Entry = 0xffa7;
const OsScreenMode = 0x355;
// A field's rows are cleared at the flyback after the next field's, so the MODE 7 field the mode changed in is gone
// only after the frame count has gone up three times.
const FramesToClearModeSeven = 3;
const RgbBits = 0xffffff;
// Long enough for the rewind history to hold two seconds, so there is one to go back to.
const RewindHistoryMs = 2500;
// [register, value, what the panel then says] for the system VIA: PCR with independent edges then outputs, ACR
// shifting out by T2 then counting pulses, and IC32's keyboard enable cleared, so port A selects a key.
const SysViaModeWrites = [
    [0xc, 0x66, "CB2 light pen: rising edge, independent"],
    [0xc, 0xee, "CB2 light pen: high output"],
    [0xb, 0x10, "SR out free-running by T2"],
    [0xb, 0x60, "T2 counts PB6 pulses"],
    [0x0, 0x03, "keys: port A"],
];
// [address, value, what the panel then says, if anything] for each disc controller: commands of each kind and shape of
// parameters, with resets or force interrupts between them, so that every set of names a row can show is shown.
const FdcModeWrites = {
    "B-DFS1.2": [
        [0, 0x53, null],
        [1, 5, "waiting for parameters"],
        [1, 2, null],
        [1, 0x21, "1 × 256 bytes"],
        [2, 1, null],
        [2, 0, null],
        [0, 0x63, null],
        [1, 1, null],
        [1, 0x10, "gap 3: 16"],
        [2, 1, null],
        [2, 0, null],
        [0, 0x7a, null],
        [1, 0x23, null],
        [1, 0x48, "value &48"],
    ],
    Master: [
        [0x24, 0x15, "MFM"],
        [0x28, 0x15, "seek"],
        [0x28, 0xd0, null],
        [0x28, 0xb5, "deleted"],
        [0x28, 0xd0, null],
        [0x28, 0xc4, "read address"],
        [0x28, 0xd0, null],
    ],
};
const DesktopPreload = readFileSync(new URL("../../src/app/preload.js", import.meta.url), "utf8");
// The desktop app's own preload, given a stand-in for the electron module so the page sees what it would there.
const DesktopPreloadScript = `((require) => { ${DesktopPreload} })(() => ({
    contextBridge: { exposeInMainWorld: (key, api) => (window[key] = api) },
    ipcRenderer: { on: () => {}, send: () => {}, sendSync: () => 0 },
}));`;

test("the top bar is one row at laptop widths", async ({ beeb, page }) => {
    const headerBar = async (width) => {
        await page.setViewportSize({ width, height: 900 });
        return page.evaluate(() => {
            const paste = document.getElementById("paste-text").getBoundingClientRect();
            return {
                height: document.getElementById("header-bar").offsetHeight,
                pasteFits: paste.width > 0 && paste.right <= innerWidth,
            };
        });
    };
    await beeb.open();
    await beeb.expectScreenText(">");
    const oneRow = await headerBar(OneRowWidth);
    for (const width of LaptopWidths) {
        expect(await headerBar(width), `the bar at ${width}px`).toEqual({ height: oneRow.height, pasteFits: true });
    }
});

test("the desktop app's page starts the machine with the page furniture its preload removes gone", async ({
    beeb,
    page,
}) => {
    await page.addInitScript(DesktopPreloadScript);
    await beeb.open();
    await beeb.expectScreenText(">");
    await expect(page.locator("#header-bar")).toHaveCount(0);
});

test("every label and lamp in the lights bar sits on one of its shared lines, and on a Mac its tooltips say ⌥ for Alt", async ({
    beeb,
    page,
}) => {
    const lightsBarItems = () =>
        page.evaluate(() =>
            [...document.querySelectorAll("#leds .slot-readout, #leds .cell")]
                .filter((item) => item.getClientRects().length)
                .map((item) => {
                    const box = item.getBoundingClientRect();
                    const group = item.parentElement.getBoundingClientRect();
                    const rects = [...item.querySelectorAll(".led, [data-icon] > svg")].map((lamp) =>
                        lamp.getBoundingClientRect(),
                    );
                    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
                    while (walker.nextNode()) {
                        if (!walker.currentNode.textContent.trim()) continue;
                        const range = document.createRange();
                        range.selectNodeContents(walker.currentNode);
                        rects.push(...range.getClientRects());
                    }
                    const centres = rects
                        .filter((rect) => rect.height)
                        .map((rect) => Math.round((rect.top + rect.bottom) / 2 - box.top));
                    return {
                        label: item.textContent.trim().replace(/\s+/g, " "),
                        fillsItsGroup: box.top === group.top && box.bottom === group.bottom,
                        centres: [...new Set(centres)],
                    };
                }),
        );
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" }));
    await beeb.open("?disc=elite.ssd&tape=Welcome.uef");
    await beeb.expectDrive0("elite.ssd");
    await expect(page.locator('#leds [title*="⌥T"]')).toHaveCount(2);
    const counter = page.locator('#leds [data-slot="tape"] .counter');
    await expect(counter).not.toBeEmpty();
    await expect(counter, "the deck's counter styling reaching the bar").toHaveCSS("box-shadow", "none");
    await expect(page.locator("#leds .virtualMHz")).not.toBeEmpty();
    for (const { width, height, lines } of LightsBarViewports) {
        await page.setViewportSize({ width, height });
        const items = await lightsBarItems();
        const where = `at ${width}x${height}: ${JSON.stringify(items)}`;
        expect(
            items.every(({ fillsItsGroup }) => fillsItsGroup),
            `items not filling their group ${where}`,
        ).toBe(true);
        const centres = items.flatMap((item) => item.centres).sort((a, b) => a - b);
        const lineCount = centres.filter((centre, i) => i === 0 || centre - centres[i - 1] > LineCentreSlackPx).length;
        expect(lineCount, `lines ${where}`).toBe(lines);
    }
});

test("the lights bar lights caps lock, as the booted machine has it, and not shift lock", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText("BASIC");
    await expect(page.locator("#capslight")).toHaveClass(/\bon\b/);
    await expect(page.locator("#shiftlight")).not.toHaveClass(/\bon\b/);
});

test("the debugger keeps its width whatever the line crediting the names says", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.evaluate((address) => window.processor.debugInstruction.add((pc) => pc === address), Oswrch);
    await beeb.pressKey("a");
    const credit = page.locator("#disassembly-panel .debug-symbols");
    const goTo = async (address) => {
        const box = page.locator("#goto-dis-addr-form .goto-addr");
        await box.fill(`$${address.toString(16)}`);
        await box.press("Enter");
    };
    // Both sets in, so neither arriving later can redraw the line under the checks.
    await goTo(BasicOswrchCall);
    await expect(credit).toContainText("MOS 1.20");
    await expect(credit).toContainText("BASIC II");
    const panelWidth = () =>
        page.locator("#disassembly-panel").evaluate((panel) => panel.getBoundingClientRect().width);
    const creditedWidth = await panelWidth();
    await credit.evaluate((line) => line.append(" · a set with a long title".repeat(20)));
    expect(await panelWidth()).toBe(creditedWidth);
    await goTo(Unnamed);
    await expect(credit).toHaveCSS("visibility", "hidden");
    expect(await panelWidth()).toBe(creditedWidth);
});

test("a wider disassembly panel shows more of each name, in one column", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+S");
    const box = page.locator("#goto-dis-addr-form .goto-addr");
    await box.fill(`$${Osbyte157Entry.toString(16)}`);
    await box.press("Enter");
    const name = page.locator("#disassembly .highlight .dis_addr .named");
    await expect(name).toHaveText("osbyte157EntryPoint");
    const shown = () => name.evaluate((node) => node.clientWidth / node.scrollWidth);
    const columnLefts = () =>
        page
            .locator("#disassembly .instr_bytes")
            .evaluateAll((nodes) => new Set(nodes.map((node) => node.getBoundingClientRect().left)).size);
    expect(await shown()).toBeLessThan(1);
    const [label, bytes] = await Promise.all(
        [".dis_addr", ".instr_bytes"].map((column) =>
            page.locator(`#disassembly .highlight ${column}`).evaluate((node) => node.getBoundingClientRect().width),
        ),
    );
    expect(label / bytes).toBeCloseTo(12 / 9);

    const handle = await page.locator("#disassembly-panel .panel-resize-left").boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 - 200, handle.y + handle.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect.poll(shown).toBe(1);
    expect(await columnLefts()).toBe(1);
});

test("the no-audio-worklet warning fits a phone and a desktop, closes without taking the keyboard, and is back on reload", async ({
    beeb,
    page,
}) => {
    await page.addInitScript(() => delete BaseAudioContext.prototype.audioWorklet);
    const warning = page.locator("#audio-warning");
    const close = warning.locator(".btn-close");
    await beeb.open();
    await expect(warning).toContainText("No audio worklet API");
    for (const viewport of [
        { width: 390, height: 844 },
        { width: 1400, height: 900 },
    ]) {
        await page.setViewportSize(viewport);
        const layout = await page.evaluate(() => {
            const box = document.querySelector("#audio-warning .btn-close").getBoundingClientRect();
            return {
                closeOnScreen: box.left >= 0 && box.right <= innerWidth && box.top >= 0,
                scrollsSideways: document.documentElement.scrollWidth > innerWidth,
            };
        });
        expect(layout, `at ${viewport.width}x${viewport.height}`).toEqual({
            closeOnScreen: true,
            scrollsSideways: false,
        });
    }
    await page.evaluate(() => {
        window.focusedInWarning = false;
        document.addEventListener("focusin", (event) => {
            if (event.target.closest("#audio-warning")) window.focusedInWarning = true;
        });
    });
    await close.click();
    await expect(warning).toBeHidden();
    expect(await page.evaluate(() => window.focusedInWarning)).toBe(false);
    await page.reload();
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("No audio worklet API");
});

const DebugPanels = ["#toolbar-panel", "#disassembly-panel", "#registers-panel", "#memory-panel"];
const boxesOf = (page, selectors) => Promise.all(selectors.map((selector) => page.locator(selector).boundingBox()));
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("a browser that refuses the page its storage still starts the machine", async ({ beeb, page }) => {
    await page.addInitScript(() => {
        for (const name of ["localStorage", "sessionStorage"]) {
            Object.defineProperty(window, name, {
                get() {
                    throw new DOMException("The operation is insecure.", "SecurityError");
                },
            });
        }
    });
    await beeb.open();
    await beeb.expectScreenText(">");
});

test("a fresh profile opens no floating panel on load", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    expect(await page.locator(".floating-panel:visible").count()).toBe(0);
});

test("Alt-S opens the debugger's panels beside the screen, g leaves them open and following the machine, and Alt-S closes them", async ({
    beeb,
    page,
}) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+S");
    for (const panel of DebugPanels) await expect(page.locator(panel)).toBeVisible();
    await beeb.expectHeld();
    const screen = await page.locator("#screen").boundingBox();
    const boxes = await boxesOf(page, DebugPanels);
    // The right-hand gutter is narrower than a disassembly line, so only the left-hand column clears the screen.
    expect(overlap(await page.locator("#memory-panel").boundingBox(), screen)).toBe(false);
    expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => overlap(a, b)))).toEqual([]);
    const current = page.locator("#disassembly .current");
    expect(await current.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);

    const cycles = page.locator("#cpu6502_cycles");
    const stoppedAt = await cycles.textContent();
    await page.keyboard.press("g");
    await expect.poll(() => cycles.textContent()).not.toBe(stoppedAt);
    for (const panel of DebugPanels) await expect(page.locator(panel)).toBeVisible();
    await beeb.pressKey("j");
    await beeb.expectScreenText(">J");

    await page.keyboard.press("Alt+S");
    const held = await beeb.expectHeld();
    await page.keyboard.press("Alt+S");
    for (const panel of DebugPanels) await expect(page.locator(panel)).toBeHidden();
    await beeb.expectRunningPast(held);
});

test("on a window wide enough, the debugger's panels default to the gutters each side of the screen", async ({
    beeb,
    page,
}) => {
    await page.setViewportSize({ width: 3440, height: 1440 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+S");
    for (const panel of DebugPanels) await expect(page.locator(panel)).toBeVisible();
    const screen = await page.locator("#screen").boundingBox();
    expect((await boxesOf(page, DebugPanels)).filter((box) => overlap(box, screen))).toEqual([]);
});

test("the disassembly and memory views fill their panels' height as they are resized, keeping what they centre on where it was, and come back at that size on reload", async ({
    beeb,
    page,
}) => {
    const views = ["#disassembly", "#memory"];
    const rowsOf = (view) =>
        page.locator(view).evaluate((container) => {
            const rows = [...container.children];
            const box = container.getBoundingClientRect();
            const last = rows.at(-1).getBoundingClientRect();
            const highlight = rows.find((row) => row.classList.contains("highlight"));
            return {
                count: rows.length,
                first: rows[0].querySelector(".addr").textContent,
                highlight: highlight.querySelector(".addr").textContent,
                highlightTop: highlight.getBoundingClientRect().top,
                highlightRow: rows.indexOf(highlight),
                // Within a pixel, as a row that layout rounding leaves a fraction short still counts.
                fits: last.bottom - box.bottom < 1,
                full: box.bottom - last.bottom < last.height,
                creditHeight: container.parentElement.querySelector(".debug-symbols").offsetHeight,
                drawn: rows.every((row) => row.matches("[data-addr]") || row.querySelector("[data-addr]") !== null),
            };
        });
    const dragBottom = async (view, dy) => {
        const handle = await page.locator(`${view}-panel .panel-resize-bottom`).boundingBox();
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + dy, { steps: 10 });
        await page.mouse.up();
    };
    await page.setViewportSize({ width: 1920, height: 1080 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+S");
    for (const view of views) await expect(page.locator(`${view}-panel`)).toBeVisible();
    await page.fill("#goto-mem-addr-form .goto-addr", "1000");
    await page.press("#goto-mem-addr-form .goto-addr", "Enter");
    const initial = await Promise.all(views.map(rowsOf));

    for (const view of views) {
        const panel = page.locator(`${view}-panel`);
        const opened = await rowsOf(view);
        const openedHeight = (await panel.boundingBox()).height;
        expect(opened.fits).toBe(true);
        await dragBottom(view, 200);
        await expect.poll(async () => (await rowsOf(view)).count).toBeGreaterThan(opened.count);
        expect(await rowsOf(view)).toMatchObject({
            first: opened.first,
            highlight: opened.highlight,
            highlightTop: opened.highlightTop,
            fits: true,
            full: true,
            drawn: true,
        });
        expect((await panel.boundingBox()).height).toBe(openedHeight + 200);
    }
    const steppedFrom = (await rowsOf("#disassembly")).highlight;
    await page.keyboard.press("n");
    await expect.poll(async () => (await rowsOf("#disassembly")).highlight).not.toBe(steppedFrom);
    for (const view of views) expect(await rowsOf(view)).toMatchObject({ fits: true, full: true });

    await dragBottom("#memory", -400);
    await expect.poll(async () => (await rowsOf("#memory")).count).toBeLessThan(initial[1].count);
    const squeezed = await rowsOf("#memory");
    expect(squeezed).toMatchObject({
        highlight: "1000",
        highlightRow: Math.floor(squeezed.count / 2),
        fits: true,
        full: true,
        creditHeight: initial[1].creditHeight,
    });

    const counts = await Promise.all(views.map(async (view) => (await rowsOf(view)).count));
    await beeb.open();
    await beeb.expectScreenText(">");
    for (const [index, view] of views.entries())
        await expect.poll(async () => (await rowsOf(view)).count).toBe(counts[index]);
    await expect
        .poll(async () => {
            const { highlightRow, count } = await rowsOf("#disassembly");
            return highlightRow - Math.floor(count / 2);
        })
        .toBe(0);

    await page.setViewportSize({ width: 1920, height: 400 });
    await expect.poll(async () => (await rowsOf("#disassembly")).count).toBeLessThan(counts[0]);
    for (const [index, view] of views.entries())
        expect(await rowsOf(view)).toMatchObject({ fits: true, full: true, creditHeight: initial[index].creditHeight });
    const shrunk = await rowsOf("#disassembly");
    expect(shrunk.highlightRow).toBe(Math.floor(shrunk.count / 2));
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect.poll(async () => (await rowsOf("#disassembly")).count).toBe(counts[0]);
});

test("a step part way through a move or resize leaves the panel where the drag has it", async ({ beeb, page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+S");
    const panel = page.locator("#memory-panel");
    await expect(panel).toBeVisible();
    const cycles = page.locator("#cpu6502_cycles");
    const stepPartWayThroughDrag = async (grip, dx, dy) => {
        const box = await page.locator(`#memory-panel ${grip}`).boundingBox();
        const from = { x: box.x + Math.min(40, box.width / 2), y: box.y + box.height / 2 };
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + dx, from.y + dy, { steps: 10 });
        const dragged = await panel.boundingBox();
        const steppedFrom = await cycles.textContent();
        await page.keyboard.press("n");
        await expect.poll(() => cycles.textContent()).not.toBe(steppedFrom);
        const afterStep = await panel.boundingBox();
        await page.mouse.up();
        return { dragged, afterStep };
    };
    const opened = await panel.boundingBox();
    const moved = await stepPartWayThroughDrag(".panel-header", 300, 150);
    expect(moved.dragged.y).toBeGreaterThan(opened.y + 100);
    expect(moved.afterStep).toEqual(moved.dragged);
    const resized = await stepPartWayThroughDrag(".panel-resize-bottom", 0, 100);
    expect(resized.dragged.height).toBeGreaterThan(opened.height + 50);
    expect(resized.afterStep).toEqual(resized.dragged);
});

test("the memory view shows 8, 16 or 32 bytes a row as its panel is widened, its rows aligned, and steps a row at a time", async ({
    beeb,
    page,
}) => {
    const memoryRows = () =>
        page.locator("#memory").evaluate((container) => {
            const rows = [...container.children];
            const highlight = rows.find((row) => row.classList.contains("highlight"));
            return {
                bytes: rows[0].querySelectorAll(".mem_bytes span").length,
                rows: rows.map((row) => parseInt(row.querySelector(".addr").textContent, 16)),
                highlight: parseInt(highlight.querySelector(".addr").textContent, 16),
                highlightRow: rows.indexOf(highlight),
                target: container.querySelector(".mem_bytes .target").dataset.addr,
                fits: rows.every((row) => row.scrollWidth <= row.clientWidth),
            };
        });
    const panel = page.locator("#memory-panel");
    const widen = async (dx) => {
        const handle = await page.locator("#memory-panel .panel-resize-right").boundingBox();
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(handle.x + handle.width / 2 + dx, handle.y + handle.height / 2, { steps: 10 });
        await page.mouse.up();
    };
    await page.setViewportSize({ width: 1920, height: 1080 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+S");
    await expect(panel).toBeVisible();
    await page.fill("#goto-mem-addr-form .goto-addr", "1234");
    await page.press("#goto-mem-addr-form .goto-addr", "Enter");
    const opened = await memoryRows();
    expect(opened).toMatchObject({ bytes: 8, highlight: 0x1230, target: `${0x1234}`, fits: true });

    for (const bytes of [16, 32]) {
        const width = (await panel.boundingBox()).width;
        const rowWidth = await page
            .locator("#memory .mem_bytes")
            .first()
            .evaluate((el) => el.offsetWidth);
        await widen(Math.ceil((rowWidth * 4) / 3) + 4);
        await expect.poll(async () => (await memoryRows()).bytes).toBe(bytes);
        const shown = await memoryRows();
        expect(shown).toMatchObject({
            highlight: 0x1234 & -bytes,
            highlightRow: opened.highlightRow,
            target: `${0x1234}`,
            fits: true,
        });
        expect(
            shown.rows.every((addr, i) => addr % bytes === 0 && (i === 0 || addr - shown.rows[i - 1] === bytes)),
        ).toBe(true);
        expect((await panel.boundingBox()).width).toBeGreaterThan(width);
    }
    const settled = (await panel.boundingBox()).width;
    await page.keyboard.press("u");
    expect(await memoryRows()).toMatchObject({ highlight: 0x1240, target: `${0x1254}` });
    expect((await panel.boundingBox()).width).toBe(settled);

    const rowWidth = await page
        .locator("#memory .mem_bytes")
        .first()
        .evaluate((el) => el.offsetWidth);
    await widen(-Math.ceil((rowWidth * 2) / 3));
    await expect.poll(async () => (await memoryRows()).bytes).toBe(16);
    expect(await memoryRows()).toMatchObject({ highlight: 0x1250, target: `${0x1254}`, fits: true });
});

test("a click on the stopped screen opens memory at the byte drawn there, and a running screen's clicks are the machine's", async ({
    beeb,
    page,
}) => {
    const Mode7Screen = { start: 0x7c00, end: 0x7c00 + 1000 };
    const target = () => page.locator("#memory .mem_bytes .target").getAttribute("data-addr");
    const centre = async () => {
        const box = await page.locator("#screen").boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    await page.setViewportSize({ width: 1920, height: 1080 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+S");
    await beeb.togglePanel("memory");
    await expect(page.locator("#memory-panel")).toBeHidden();
    await expect(page.locator("#cub-monitor")).toHaveCSS("cursor", "crosshair");

    await centre();
    await expect(page.locator("#memory-panel")).toBeVisible();
    const drawn = await page.evaluate(() => window.processor.video.addressShownAt(0.5, 0.5));
    expect(drawn).toBeGreaterThanOrEqual(Mode7Screen.start);
    expect(drawn).toBeLessThan(Mode7Screen.end);
    expect(await target()).toBe(`${drawn}`);

    await page.fill("#goto-mem-addr-form .goto-addr", "1234");
    await page.press("#goto-mem-addr-form .goto-addr", "Enter");
    await page.keyboard.press("g");
    await expect(page.locator("#cub-monitor")).not.toHaveCSS("cursor", "crosshair");
    await centre();
    expect(await target()).toBe(`${0x1234}`);
});

test("Alt-D shows and hides the debugger's panels with the machine left running, and the Debug menu does too", async ({
    beeb,
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+D");
    for (const panel of DebugPanels) await expect(page.locator(panel)).toBeVisible();
    const boxes = await boxesOf(page, DebugPanels);
    expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => overlap(a, b)))).toEqual([]);
    await beeb.expectRunningPast(await beeb.cycles());
    await page.keyboard.press("Alt+D");
    for (const panel of DebugPanels) await expect(page.locator(panel)).toBeHidden();

    await beeb.togglePanel("memory");
    await expect(page.locator("#memory-panel")).toBeVisible();
    await expect(page.locator('#debug-menu [data-panel="memory"]')).toBeHidden();
    await beeb.pressKey("k");
    await beeb.expectScreenText(">K");
});

test("a panel's keys act only while the machine is stopped, and every other key still reaches the machine", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+D");
    const memoryAt = page.locator("#memory .highlight .dis_addr");
    await expect(memoryAt).toHaveText("0000");
    await beeb.pressKey("u");
    await beeb.expectScreenText(">U");
    await expect(memoryAt).toHaveText("0000");

    await page.keyboard.press("Alt+S");
    await beeb.expectHeld();
    await page.keyboard.press("u");
    await expect(memoryAt).toHaveText("0008");
    const disassemblyAt = page.locator("#disassembly .highlight .dis_addr");
    const before = await disassemblyAt.textContent();
    await page.keyboard.press("j");
    await expect(disassemblyAt).not.toHaveText(before);
    await beeb.expectHeld();
    await page.keyboard.press("g");
    await beeb.pressKey("x");
    await beeb.expectScreenText(">UX");
});

test("a stop picked from the Breakpoints panel's Stop on menu leaves the keyboard to the machine, whose Escape the open menu keeps, and stops it at a BRK", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("breakpoints");
    const stopOn = page.locator("#breakpoints-panel .bp-stop-on");
    const menu = page.locator(".bp-stop-menu");
    await stopOn.click();
    await menu.locator('.bp-stop-choice:text-is("BRK")').click();
    await expect(menu).toBeHidden();
    await expect(page.locator("#breakpoints-panel .bp-kind")).toHaveText(["BRK"]);
    await beeb.pressKey("x");
    await beeb.expectScreenText(">X");
    await stopOn.click();
    await expect(menu).toBeVisible();
    // BASIC reports an Escape with a BRK, so one reaching the machine would stop it here.
    await beeb.expectKeyKept("Escape");
    await expect(menu).toBeHidden();
    await beeb.pressKey("y");
    await beeb.expectScreenText(">XY");
    // A mistake, which BASIC reports with a BRK.
    await beeb.pressKey("Enter");
    await expect(page.locator("#breakpoints-panel tr.bp-stopped")).toHaveCount(1);
    await beeb.expectHeld();
});

test("the system VIA panel opens from the Debug menu, keeps up with the running machine, leaves it the keyboard, and reopens on reload", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("sysvia");
    const panel = page.locator("#sysvia-panel");
    await expect(panel).toBeVisible();
    const register = (name) => panel.locator(`.decoded-registers tr:has(th:text-is("${name}"))`);
    const timer1 = register("T1C").locator(".decoded-hex");
    const shown = await timer1.textContent();
    await expect.poll(() => timer1.textContent()).not.toBe(shown);
    await expect(register("IC32").locator(".decoded-meaning")).toContainText("keys: autoscan");
    const keyA = panel.locator('.key-matrix td[title="a: column 1, row 4"]');
    await page.keyboard.down("a");
    await expect(keyA).toHaveClass(/held/);
    await page.keyboard.up("a");
    await expect(keyA).not.toHaveClass(/held/);
    await page.reload();
    await expect(panel).toBeVisible();
    await expect(timer1).not.toBeEmpty();
});

/** Each size a panel's body is seen at, a frame at a time, and whether its content fits it, until sizesSampled. */
function sampleSizes(page, panel) {
    return page.evaluate((panel) => {
        const body = document.querySelector(`${panel} .panel-body`);
        window.e2eSizes = new Set();
        window.e2eSampling = true;
        const sample = () => {
            const fits = body.scrollWidth <= body.clientWidth && body.scrollHeight <= body.clientHeight;
            window.e2eSizes.add(`${body.scrollWidth}x${body.scrollHeight}, fits: ${fits}`);
            if (window.e2eSampling) requestAnimationFrame(sample);
        };
        sample();
    }, panel);
}

const sizesSampled = (page) =>
    page.evaluate(() => {
        window.e2eSampling = false;
        return [...window.e2eSizes];
    });

test("the system VIA panel's content fits the size it opened at, and keeps its size as the machine runs, keys come and go, and its modes change", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("sysvia");
    await sampleSizes(page, "#sysvia-panel");
    await beeb.pressKey("a");
    await beeb.pressKey("Enter");
    await page.click("#debug-pause");
    const shown = await page.evaluate(async (writes) => {
        const panel = document.getElementById("sysvia-panel");
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const seen = [];
        for (const [register, value, text] of writes) {
            window.processor.sysvia.write(register, value);
            // The panel redraws once the machine has moved on, which a cycle or two may not, past an instruction.
            window.processor.execute(16);
            await frame();
            await frame();
            if (panel.textContent.includes(text)) seen.push(text);
        }
        return seen;
    }, SysViaModeWrites);
    expect(shown).toEqual(SysViaModeWrites.map(([, , text]) => text));
    expect(await sizesSampled(page)).toEqual([expect.stringMatching(/fits: true$/)]);
});

test("the user VIA panel names the printer and user port lines, and fits its content", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("uservia");
    const panel = page.locator("#uservia-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("CA2 printer strobe");
    await expect(panel).toContainText("CB1 user port");
    const fits = await panel
        .locator(".panel-body")
        .evaluate((body) => body.scrollWidth <= body.clientWidth && body.scrollHeight <= body.clientHeight);
    expect(fits).toBe(true);
});

test("the CRTC panel follows a change of mode, its content fitting the size it opened at throughout", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("crtc");
    const panel = page.locator("#crtc-panel");
    await expect(panel).toContainText("interlace sync and video");
    await expect(panel).toContainText("at &7c00");
    await sampleSizes(page, "#crtc-panel");
    for (const key of ["m", "o", "d", "e", "Space", "0", "Enter"]) await beeb.pressKey(key);
    await expect(panel).toContainText("80 chars shown");
    await expect(panel).toContainText("at &3000");
    expect(await sizesSampled(page)).toEqual([expect.stringMatching(/fits: true$/)]);
});

test("the sound chip panel opens from the Debug menu, names a tone's note, and fits its content", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    const A440Writes = [0x8c, 0x11, 0x90];
    await page.evaluate((writes) => writes.forEach((value) => window.processor.soundChip.poke(value)), A440Writes);
    await beeb.togglePanel("soundchip");
    const panel = page.locator("#soundchip-panel");
    await expect(panel).toContainText("A4 +1c");
    const fits = await panel
        .locator(".panel-body")
        .evaluate((body) => body.scrollWidth <= body.clientWidth && body.scrollHeight <= body.clientHeight);
    expect(fits).toBe(true);
});

for (const [model, writes] of Object.entries(FdcModeWrites)) {
    test(`the disc controller panel on the ${model} opens from the Debug menu, fits its content, and keeps its size as commands of every kind come and go and the log fills`, async ({
        beeb,
        page,
    }) => {
        await beeb.open(`?model=${model}`);
        await beeb.expectScreenText(">");
        await beeb.togglePanel("fdc");
        await page.click("#fdc-panel .fdc-log-commands");
        await page.evaluate(() => {
            const body = document.querySelector("#fdc-panel .panel-body");
            window.e2eSizes = new Set();
            window.e2eSampling = true;
            const sample = () => {
                const fits = body.scrollWidth <= body.clientWidth && body.scrollHeight <= body.clientHeight;
                window.e2eSizes.add(`${body.scrollWidth}x${body.scrollHeight}, fits: ${fits}`);
                if (window.e2eSampling) requestAnimationFrame(sample);
            };
            sample();
        });
        await page.click("#debug-pause");
        const shown = await page.evaluate(async (writes) => {
            const panel = document.getElementById("fdc-panel");
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const seen = [];
            for (const [address, value, text] of writes) {
                window.processor.fdc.write(address, value);
                // Long enough for an aborted 1770 command to drop busy, and for the panel to see the machine move on.
                window.processor.execute(2000);
                await frame();
                await frame();
                if (text && panel.textContent.includes(text)) seen.push(text);
            }
            window.e2eSampling = false;
            return seen;
        }, writes);
        expect(shown).toEqual(writes.map(([, , text]) => text).filter((text) => text));
        await expect(page.locator("#fdc-panel .fdc-log")).not.toBeEmpty();
        expect(await page.evaluate(() => [...window.e2eSizes])).toEqual([expect.stringMatching(/fits: true$/)]);
    });
}

test("the disc controller panel's log keeps the newest line in view as lines come while the machine runs, past its cap, until scrolled back up", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("fdc");
    const views = await page.evaluate(async () => {
        const log = document.querySelector("#fdc-panel .fdc-log");
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const atBottom = () => log.scrollTop + log.clientHeight >= log.scrollHeight - 1;
        // Writes to an address the 8271 does not decode, each of which it logs as a warning, from timers as the
        // machine's own ticks are, between the frames the panel draws in.
        const lines = async (frames) => {
            for (let value = 0; value < frames; ++value) {
                await new Promise((resolve) => setTimeout(resolve));
                for (let line = 0; line < 560; ++line) window.processor.fdc.write(3, value & 0xff);
                await frame();
            }
            await frame();
            await frame();
        };
        await lines(35);
        const followed = {
            lines: log.childElementCount,
            first: log.firstElementChild.textContent,
            atBottom: atBottom(),
        };
        log.scrollTop = 0;
        await frame();
        await lines(8);
        return { followed, scrolledUp: { top: log.scrollTop, atBottom: atBottom() } };
    });
    expect(views).toEqual({
        followed: { lines: 10000, first: "warning: write to unwired register: &0003=&11", atBottom: true },
        scrolledUp: { top: 0, atBottom: false },
    });
});

test("the BASIC panel opens from the Debug menu at the prompt, its content no wider than the size it opened at", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("basic");
    const panel = page.locator("#basic-panel");
    await expect(panel).toContainText("No program line running");
    await expect(panel).toContainText("Z%");
    expect(await panel.locator(".panel-body").evaluate((body) => body.scrollWidth <= body.clientWidth)).toBe(true);
});

test("a state saved at a breakpoint loads paused there in the debugger, on this machine or another, and one continue runs past it", async ({
    beeb,
    page,
}) => {
    const pc = () => page.evaluate(() => window.processor.pc);
    const where = async () => ({ pc: await pc(), cycles: await beeb.cycles() });
    const stoppedAtOswrch = page.locator("#disassembly .highlight .dis_addr");
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.evaluate((address) => window.processor.debugInstruction.add((at) => at === address), Oswrch);
    await beeb.pressKey("a");
    await expect(stoppedAtOswrch).toHaveText(/^ffee /);
    const savedAt = await where();
    const download = page.waitForEvent("download");
    await page.locator("#save-state").dispatchEvent("click");
    const saved = await (await download).path();
    await page.click("#debug-play");
    await beeb.expectRunningPast(savedAt.cycles);

    // Each load starts with the machine running. The play button comes on as soon as the load holds the machine,
    // before the state is in, and the debugger's panels stay open from before; the machine arriving where it was
    // saved is what says it is in.
    const loadAndContinue = async () => {
        await page.setInputFiles("#load-state", saved);
        // A load from another model goes by way of a reload, which nothing can be asked across.
        const whereIfThere = async () => {
            try {
                return await where();
            } catch {
                return null;
            }
        };
        await expect.poll(whereIfThere).toEqual(savedAt);
        await expect(page.locator("#debug-play")).toBeEnabled();
        await expect(stoppedAtOswrch).toHaveText(/^ffee /);
        const loaded = await beeb.expectHeld();
        await page.click("#debug-play");
        await beeb.expectRunningPast(loaded);
        await expect.poll(pc).not.toBe(Oswrch);
    };

    await loadAndContinue();

    await beeb.open("?model=Master");
    await beeb.expectScreenText(">");
    await loadAndContinue();
});

test("Alt+M opens the media window with the search box focused, and while the window has the keyboard the machine gets none of it", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.keyboard.press("Alt+M");
    await expect(page.locator("#media-panel")).toBeVisible();
    await expect(page.locator("#media-search")).toBeFocused();
    await page.keyboard.type("welcome");
    await expect(page.locator("#media-search")).toHaveValue("welcome");
    await page.focus("#media-close");
    await beeb.expectKeyKept("a");
    await page.keyboard.press("Escape");
    await expect(page.locator("#media-panel")).toBeHidden();
    await beeb.pressKey("b");
    await beeb.expectScreenText(">B");
    expect(await beeb.screenText()).not.toMatch(/WELCOME|>AB/);
});

test("the page's sound runs through one BeebAudio: one context each for the chip and the Music 5000, each with the machine's worklet on it, and a click runs both", async ({
    beeb,
    page,
}) => {
    await page.addInitScript(() => {
        const made = (window.audioMade = { contexts: [], nodes: [] });
        const Context = window.AudioContext;
        window.AudioContext = class extends Context {
            constructor(...args) {
                super(...args);
                made.contexts.push(this);
            }
        };
        const Node = window.AudioWorkletNode;
        window.AudioWorkletNode = class extends Node {
            constructor(context, name, options) {
                super(context, name, options);
                made.nodes.push([made.contexts.indexOf(context), name]);
            }
        };
    });
    await beeb.open("?hasMusic5000=true");
    await beeb.expectScreenText(">");
    await page.locator("#cub-monitor").click();
    await expect
        .poll(() => page.evaluate(() => window.audioMade.contexts.map(({ state }) => state)))
        .toEqual(["running", "running"]);
    expect(await page.evaluate(() => window.audioMade.nodes.sort(([a], [b]) => a - b))).toEqual([
        [0, "sound-chip-processor"],
        [1, "music5000"],
    ]);
});

test("a paste into the paste box is typed into the machine", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.locator("#paste-text").evaluate((box) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "PRINT");
        box.focus();
        box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    });
    await beeb.expectScreenText(">PRINT");
});

test("a click on the screen of a jsbeeb framed by another site gives the frame the keyboard, and a click on the host page takes it back", async ({
    beeb,
    page,
    baseURL,
}) => {
    const embedder = createServer((request, response) => {
        response.setHeader("Content-Type", "text/html");
        response.end(`
            <script>window.hostKeys = []; addEventListener("keydown", (e) => hostKeys.push(e.key));</script>
            <iframe src="${new URL("?embed", baseURL)}" width="1000" height="800"></iframe>`);
    });
    await new Promise((resolve) => embedder.listen(0, "127.0.0.1", resolve));
    // A loopback name other than the frame's, so a different site; Chrome blocks a public page framing a local one.
    const hostName = new URL(baseURL).hostname === "127.0.0.1" ? "localhost" : "127.0.0.1";
    await beeb.routed;
    try {
        await page.goto(`http://${hostName}:${embedder.address().port}/`);
        const frame = await (await page.locator("iframe").elementHandle()).contentFrame();
        await expect.poll(() => frame.evaluate(() => window.processor?.sysvia !== undefined)).toBe(true);

        await frame.locator("#cub-monitor").click();
        await page.keyboard.down("a");
        await expect.poll(() => frame.evaluate(() => window.processor.sysvia.hasAnyKeyDown())).toBe(true);
        expect(await page.evaluate(() => window.hostKeys)).toEqual([]);

        await page.mouse.click(1200, 100);
        await expect.poll(() => frame.evaluate(() => window.processor.sysvia.hasAnyKeyDown())).toBe(false);
        await page.keyboard.up("a");
    } finally {
        embedder.close();
    }
});

test("the media window fills a phone's screen without scrolling sideways, and its bays show one thing at a time", async ({
    beeb,
    page,
}) => {
    await page.setViewportSize({ width: 600, height: 800 });
    await beeb.open("?disc=elite.ssd");
    await beeb.expectDrive0("elite.ssd");
    // The top bar is folded into its hamburger at this width; the touch keyboard's media button still opens it.
    await page.click("#touch-keyboard .tk-media");
    await expect(page.locator("#media-panel")).toBeVisible();
    await page.click('#media-into [data-target="1"]');
    const fit = await page.evaluate(() => {
        const panel = document.getElementById("media-panel");
        const box = panel.getBoundingClientRect();
        return {
            rightEdge: box.right,
            width: box.width,
            innerWidth: window.innerWidth,
            pageScrollsSideways: document.documentElement.scrollWidth > window.innerWidth,
            panelScrollsSideways: panel.scrollWidth > panel.clientWidth,
            onTopAtTheBottom: panel.contains(document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 5)),
        };
    });
    expect(fit.rightEdge).toBeLessThanOrEqual(fit.innerWidth);
    expect(fit.width).toBe(fit.innerWidth);
    expect(fit.pageScrollsSideways).toBe(false);
    expect(fit.panelScrollsSideways).toBe(false);
    expect(fit.onTopAtTheBottom).toBe(true);

    // The archives' listing arriving redraws the bays from the drives, undoing a state forced on one before it.
    await expect(page.locator("#media-count")).not.toBeEmpty();
    const bay = (drive) => page.locator(`.bay[data-drive="${drive}"]`);
    const shown = async (drive) => ({
        note: await bay(drive).locator(".empty-note").isVisible(),
        jacket: await bay(drive).locator(".jacket").isVisible(),
    });
    await expect(bay(0)).toHaveAttribute("data-state", "loaded");
    expect(await shown(0)).toEqual({ note: false, jacket: true });
    await expect(bay(1)).toHaveAttribute("data-state", "empty");
    expect(await shown(1)).toEqual({ note: true, jacket: false });
    await bay(1).evaluate((element) => (element.dataset.state = "busy"));
    expect(await shown(1)).toEqual({ note: false, jacket: true });
});

test.describe("on a phone", () => {
    test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

    test("SHIFT+BREAK on the on-screen keyboard boots the disc with both thumbs lifted together", async ({
        beeb,
        page,
    }) => {
        await beeb.open("?disc=Welcome.ssd");
        await beeb.expectScreenText(">");
        const cdp = await page.context().newCDPSession(page);
        const touchPoint = async (label, id) => {
            const key = page.locator("#touch-keyboard .tk-key:visible", { hasText: new RegExp(`^${label}$`) });
            const box = await key.first().boundingBox();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2, id };
        };
        const shift = await touchPoint("SHIFT", 1);
        const breakKey = await touchPoint("BREAK", 2);
        const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
        await touch("touchStart", [shift]);
        await touch("touchStart", [shift, breakKey]);
        await beeb.runFor(50);
        await touch("touchEnd", [breakKey]);
        await touch("touchEnd", []);
        await beeb.expectScreenText("automatically loaded");
    });

    test("a landscape phone shows the game pad beside the picture in place of the navbar, and upright shows the keys as they were left, even after a reload", async ({
        beeb,
        page,
    }) => {
        const keyboard = page.locator("#touch-keyboard");
        const toggle = page.locator("#touch-keyboard-toggle");
        const navbar = page.locator("#header-bar");
        const layer = (name) => page.locator(`#touch-keyboard .tk-layer[data-name="${name}"]`);
        const turn = (width, height) => page.setViewportSize({ width, height });
        await beeb.open();
        await expect(layer("main")).toBeVisible();
        await expect(page.locator("#touch-keyboard .tk-rotate-hint")).toBeVisible();
        const monitor = await page.locator("#cub-monitor").boundingBox();
        expect(monitor.y + monitor.height).toBeLessThanOrEqual((await keyboard.boundingBox()).y);

        await turn(844, 390);
        await expect(layer("pad")).toBeVisible();
        await expect(layer("main")).toBeHidden();
        await expect(navbar).toBeHidden();
        await expect(page.locator("#leds")).toBeHidden();
        const sides = async () => {
            const picture = await page.locator("#cub-monitor").boundingBox();
            const left = await page.locator("#touch-keyboard .tk-pad-side.left").boundingBox();
            const right = await page.locator("#touch-keyboard .tk-pad-side.right").boundingBox();
            return {
                clear: left.x + left.width <= picture.x && right.x >= picture.x + picture.width,
                pictureFits: picture.y + picture.height <= 390,
            };
        };
        expect(await sides()).toEqual({ clear: true, pictureFits: true });
        await page.locator("#touch-keyboard .tk-menu").tap();
        await expect(navbar).toBeVisible();
        expect((await keyboard.boundingBox()).y).toBeGreaterThanOrEqual((await navbar.boundingBox()).height);
        await turn(412, 915);
        await turn(844, 390);
        await expect(navbar).toBeHidden();

        await turn(412, 915);
        await expect(layer("main")).toBeVisible();
        await expect(navbar).toBeVisible();
        await page.locator("#touch-keyboard .tk-key", { hasText: /^more$/ }).tap();
        await page.locator("#touch-keyboard .tk-key:visible", { hasText: /^pad$/ }).tap();
        await expect(layer("pad")).toBeVisible();
        await page.reload();
        await expect(layer("pad")).toBeVisible();

        await page.locator("#touch-keyboard .tk-hide").tap();
        await turn(844, 390);
        await expect(keyboard).toBeHidden();
        await expect(toggle).toBeVisible();
        await expect(navbar).toBeVisible();
        await page.reload();
        await expect(toggle).toBeVisible();
        await toggle.tap();
        await expect(layer("pad")).toBeVisible();
    });

    test("the d-pad presses two keys at a corner, follows a sliding thumb, and lets go of them when the phone turns or the layer changes", async ({
        beeb,
        page,
    }) => {
        await page.setViewportSize({ width: 844, height: 390 });
        await beeb.open();
        await beeb.expectScreenText(">");
        const held = () =>
            page.evaluate(() =>
                ["Z", "X", "COLON_STAR", "SLASH"].filter((key) => {
                    const [column, row] = window.processor.model.keys[key];
                    return window.processor.sysvia.keys[column][row];
                }),
            );
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
        const onDpad = async () => {
            const dpad = await page.locator("#touch-keyboard .tk-dpad").boundingBox();
            return (across, down) => ({ x: dpad.x + dpad.width * across, y: dpad.y + dpad.height * down, id: 1 });
        };
        let at = await onDpad();
        await touch("touchStart", [at(0.1, 0.1)]);
        await expect.poll(held).toEqual(["Z", "COLON_STAR"]);
        await touch("touchMove", [at(0.1, 0.5)]);
        await expect.poll(held).toEqual(["Z"]);
        await touch("touchMove", [at(0.9, 0.9)]);
        await expect.poll(held).toEqual(["X", "SLASH"]);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect.poll(held).toEqual([]);
        await touch("touchEnd", []);

        await page.locator("#touch-keyboard .tk-key", { hasText: /^more$/ }).tap();
        await page.locator("#touch-keyboard .tk-key:visible", { hasText: /^pad$/ }).tap();
        at = await onDpad();
        const tapWhileHolding = async (selector) => {
            await touch("touchStart", [at(0.1, 0.5)]);
            await expect.poll(held).toEqual(["Z"]);
            const box = await page.locator(`#touch-keyboard ${selector}`).boundingBox();
            const other = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 2 };
            await touch("touchStart", [at(0.1, 0.5), other]);
            await touch("touchEnd", [at(0.1, 0.5)]);
        };
        await touch("touchStart", [at(0.1, 0.5)]);
        await expect.poll(held).toEqual(["Z"]);
        // A second finger's tap is no click to Chrome, so the button is clicked as a mouse would.
        await page.locator("#touch-keyboard .tk-preset").dispatchEvent("click");
        await expect(page.locator("#touch-keyboard .tk-preset")).toHaveText("⇄ ZXMKL");
        await touch("touchMove", [at(0.1, 0.1)]);
        await expect.poll(held).toEqual([]);
        await touch("touchEnd", []);
        await tapWhileHolding(".tk-key.layer.portrait");
        await touch("touchMove", [at(0.1, 0.1)]);
        await expect.poll(held).toEqual([]);
        await touch("touchEnd", []);
    });

    test("the pad's preset is remembered, the classic one presses what the URL's gamepad mapping says, Exile's aim is a column and it has no digits, and only keys on the function row stay off the upright pad", async ({
        beeb,
        page,
    }) => {
        await page.setViewportSize({ width: 844, height: 390 });
        await beeb.open("?GP.LEFT=CAPSLOCK&GP.FIRE=F0");
        const preset = page.locator("#touch-keyboard .tk-preset");
        const key = (selector) => page.locator(`#touch-keyboard ${selector}`);
        await expect(preset).toHaveText("⇄ classic");
        await expect(key(".tk-dpad .left")).toContainText("CAPS");
        const digitOne = key(".tk-pad-group .tk-key").filter({ hasText: /^!1$/ });
        await expect(digitOne).toHaveCount(1);
        await expect(key(".tk-dpad .tk-meaning")).toHaveCount(0);
        await page.locator("#touch-keyboard .tk-key.landscape").tap();
        await expect(page.locator(".toast", { hasText: "Turn the phone upright to type." })).toBeVisible();

        await page.setViewportSize({ width: 390, height: 844 });
        await key(".tk-key")
            .filter({ hasText: /^more$/ })
            .tap();
        await key(".tk-key:visible").filter({ hasText: /^pad$/ }).tap();
        await expect(key(".tk-pad-fire .fire")).toBeVisible();
        await preset.tap();
        await expect(key(".tk-dpad .up")).toContainText("K");
        await preset.tap();
        await expect(preset).toHaveText("⇄ Exile");
        const weapon = key(".tk-pad-group .tk-key").filter({ hasText: "pistol" });
        await expect(weapon).toBeHidden();
        await page.setViewportSize({ width: 844, height: 390 });
        await expect(weapon).toBeVisible();
        await expect(digitOne).toHaveCount(0);
        await expect(key(".tk-dpad .up .tk-meaning")).toHaveText("jet / jump");
        const aim = await Promise.all(
            ["▲", "●", "▼"].map((mark) =>
                key(".tk-pad-group.tk-pad-column .tk-key").filter({ hasText: mark }).boundingBox(),
            ),
        );
        expect(aim.map((box) => box.x)).toEqual([aim[0].x, aim[0].x, aim[0].x]);
        expect(aim[0].y < aim[1].y && aim[1].y < aim[2].y).toBe(true);
        await page.reload();
        await expect(preset).toHaveText("⇄ Exile");
    });

    test("a touch in the gap between keys presses the nearer one", async ({ beeb, page }) => {
        await beeb.open();
        await beeb.expectScreenText(">");
        const q = await page.locator("#touch-keyboard .tk-key:visible", { hasText: /^Q$/ }).boundingBox();
        await page.touchscreen.tap(q.x + q.width + 1, q.y + q.height / 2);
        await beeb.expectScreenText(">Q");
    });

    test("a touch on the on-screen keys leaves the browser no gesture of its own", async ({ beeb, page }) => {
        await beeb.open();
        await page.evaluate(() => {
            window.touchDefaultPrevented = [];
            window.addEventListener("touchstart", (evt) => window.touchDefaultPrevented.push(evt.defaultPrevented));
        });
        await page.locator("#touch-keyboard .tk-key:visible", { hasText: /^A$/ }).tap();
        expect(await page.evaluate(() => window.touchDefaultPrevented)).toEqual([true]);
    });

    test("the on-screen keyboard presses nothing while the machine is stopped", async ({ beeb, page }) => {
        await beeb.open();
        await beeb.expectScreenText(">");
        await page.evaluate(() => document.getElementById("debug-pause").click());
        await beeb.expectHeld();
        await page.locator("#touch-keyboard .tk-key:visible", { hasText: /^A$/ }).tap();
        expect(await page.evaluate(() => window.processor.sysvia.hasAnyKeyDown())).toBe(false);
        await page.locator("#touch-keyboard .tk-key", { hasText: /^more$/ }).tap();
        await expect(page.locator('#touch-keyboard .tk-layer[data-name="more"]')).toBeVisible();
    });

    test("the on-screen keyboard's legends load Open Gorton, which carries the function keys' f and the cursor keys' arrows", async ({
        beeb,
        page,
    }) => {
        await beeb.open();
        await beeb.expectScreenText(">");
        const gortonStatus = () =>
            page.evaluate(
                () => [...document.fonts].find((face) => face.family.replaceAll('"', "") === "Open Gorton")?.status,
            );
        await expect.poll(gortonStatus).toBe("loaded");
        // The advances in tools/make-touch-keyboard-font.py's output, in thousandths of an em; a fallback font's differ.
        const advances = await page.evaluate(() => {
            const context = document.createElement("canvas").getContext("2d");
            context.font = '1000px "Open Gorton"';
            return [..."f0←↑→↓"].map((legend) => Math.round(context.measureText(legend).width));
        });
        expect(advances).toEqual([376, 627, 1100, 550, 1100, 550]);
        await expect(page.locator("#touch-keyboard .tk-key.fkey .tk-digit")).toHaveText(
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(String),
        );
    });

    test("an embedded page has no on-screen keyboard", async ({ beeb, page }) => {
        await beeb.open("?embed");
        await beeb.expectScreenText(">");
        await expect(page.locator("#touch-keyboard, #touch-keyboard-toggle")).toHaveCount(0);
    });
});

test.describe("with a touch screen beside a trackpad", () => {
    // Launch options cannot vary within this file, and touch emulation makes the touch screen the main pointer too.
    test.beforeEach(({ page }) =>
        page.addInitScript(() => {
            const matchMedia = window.matchMedia.bind(window);
            window.matchMedia = (query) => (query === "(any-pointer: coarse)" ? { matches: true } : matchMedia(query));
        }),
    );

    test("the on-screen keyboard starts closed behind its button, which opens it for good, and touchkeys opens it", async ({
        beeb,
        page,
    }) => {
        const keys = page.locator('#touch-keyboard .tk-layer[data-name="main"]');
        const toggle = page.getByTitle("Show the on-screen keyboard");
        await beeb.open();
        await expect(toggle).toBeVisible();
        await expect(keys).toBeHidden();
        await beeb.open("?touchkeys");
        await expect(keys).toBeVisible();
        await beeb.open();
        await expect(keys).toBeHidden();
        await toggle.click();
        await expect(keys).toBeVisible();
        await page.reload();
        await expect(keys).toBeVisible();
    });
});

test("a window without a touch screen gets the on-screen keyboard only when narrow, with no hint to turn it for the game pad", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await expect(page.locator("#touch-keyboard, #touch-keyboard-toggle")).toHaveCount(0);
    await page.setViewportSize({ width: 600, height: 800 });
    await page.reload();
    await expect(page.locator('#touch-keyboard .tk-layer[data-name="main"]')).toBeVisible();
    await expect(page.locator("#touch-keyboard .tk-rotate-hint")).toBeHidden();
});

test("each of help's tabs fits a desktop or tablet window whole and a phone's width, and opens on the debugging tab while paused or debugging", async ({
    beeb,
    page,
}) => {
    const helpLayout = () =>
        page.evaluate(() => {
            const modal = document.getElementById("help");
            const body = modal.querySelector(".modal-body");
            const close = modal.querySelector(".btn-close").getBoundingClientRect();
            return {
                closeOnScreen: close.top >= 0 && close.bottom <= innerHeight,
                modalScrolls: modal.scrollHeight > modal.clientHeight,
                bodyScrolls: body.scrollHeight > body.clientHeight,
                scrollsSideways: body.scrollWidth > body.clientWidth || modal.scrollWidth > modal.clientWidth,
            };
        });
    const tabs = page.locator("#help [data-bs-toggle='tab']");
    const layoutOfEachTab = async (size) => {
        await page.setViewportSize(size);
        const layouts = {};
        for (const tab of await tabs.all()) {
            await tab.click();
            await expect(page.locator(`${await tab.getAttribute("data-bs-target")}.show`)).toBeVisible();
            layouts[(await tab.textContent()).trim()] = await helpLayout();
        }
        return layouts;
    };
    const fitsWhole = { closeOnScreen: true, modalScrolls: false, bodyScrolls: false, scrollsSideways: false };
    const openHelp = async () => {
        await beeb.armModalShown("help");
        await page.evaluate(() => document.querySelector('a[data-bs-target="#help"]').click());
        await beeb.expectModalShown();
    };

    await page.setViewportSize({ width: 1920, height: 940 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await openHelp();
    const tabNames = (await tabs.allTextContents()).map((name) => name.trim());
    const everyTab = (layout) => Object.fromEntries(tabNames.map((name) => [name, layout]));
    expect(await layoutOfEachTab({ width: 1920, height: 940 })).toEqual(everyTab(fitsWhole));
    expect(await layoutOfEachTab({ width: 768, height: 1024 })).toEqual(everyTab(fitsWhole));

    const onPhone = await layoutOfEachTab({ width: 390, height: 844 });
    expect(onPhone.Keyboard.bodyScrolls).toBe(true);
    for (const layout of Object.values(onPhone)) {
        expect({ ...layout, bodyScrolls: false }).toEqual(fitsWhole);
    }
    expect(await page.locator("#help .help-tabs").evaluate((row) => row.scrollWidth > row.clientWidth)).toBe(true);

    await page.setViewportSize({ width: 1920, height: 940 });
    await tabs.first().click();
    for (const stop of ["Alt+P", "Alt+S"]) {
        await page.keyboard.press("Escape");
        await beeb.expectRunningPast(await beeb.cycles());
        await page.keyboard.press(stop);
        await openHelp();
        await expect(page.locator("#help-debugging.show"), stop).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.locator("#help")).toBeHidden();
        await page.keyboard.press(stop);
        await openHelp();
        await expect(page.locator("#help-start.show"), `after ${stop} again`).toBeVisible();
    }
});

test("settings hold the emulator while open, a restart is asked about from inside their close, and a setting survives a reload", async ({
    beeb,
    page,
}) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await expect(page.locator("#audio-output .active")).not.toHaveAttribute("data-output", "board");
    await beeb.armModalShown("configuration");
    await page.click('a[data-bs-target="#configuration"]');
    await expect(page.locator("#debug-pause")).toBeDisabled();
    await beeb.expectModalShown();
    await beeb.expectHeld();
    await page.click("#audioOutputDropdown");
    await page.click('#configuration .audio-output-option[data-output="board"]');
    await expect(page.locator("#audio-output .active")).toHaveAttribute("data-output", "board");
    await page.click("#bbc-model-dropdown");
    await page.click('#configuration .model-menu a[data-target="Master"]');
    await beeb.armModalShown("are-you-sure");
    await page.click("#configuration .btn-close");
    await beeb.expectModalShown();
    const held = await beeb.expectHeld();
    await page.click("#are-you-sure .ays-no");
    await expect(page.locator("#are-you-sure")).toBeHidden();
    await expect(page.locator("#configuration")).toBeHidden();
    await beeb.expectRunningPast(held);
    // Back to a bare URL: only browser storage can carry the setting across.
    await beeb.open();
    await beeb.expectScreenText(">");
    await expect(page.locator("#audio-output .active")).toHaveAttribute("data-output", "board");
});

test("a panel dragged to the right edge stays on it as the window grows, returns unchanged after a shrink, and reopens there, and a resize keeps a panel's scroll", async ({
    beeb,
    page,
}) => {
    const box = async () => {
        const { x, y, width, height } = await page.locator("#watch-panel").boundingBox();
        return { x, y, width, height };
    };
    await page.setViewportSize({ width: 1280, height: 720 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("watches");
    const header = page.locator("#watch-panel .panel-title");
    const grab = await header.boundingBox();
    await page.mouse.move(grab.x + 5, grab.y + 5);
    await page.mouse.down();
    await page.mouse.move(1270, 360, { steps: 10 });
    await page.mouse.up();
    const onEdge = await box();
    expect(onEdge.x + onEdge.width).toBe(1280);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect.poll(async () => (await box()).x + onEdge.width).toBe(1920);
    await page.setViewportSize({ width: 700, height: 500 });
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(box).toEqual(onEdge);

    await beeb.open();
    await beeb.expectScreenText(">");
    await expect(page.locator("#watch-panel")).toBeVisible();
    expect(await box()).toEqual(onEdge);

    for (const address of ["&70", "&71", "&72", "&73", "&74", "&75", "&76", "&77"]) {
        await page.fill("#watch-add", address);
        await page.press("#watch-add", "Enter");
    }
    const handle = await page.locator("#watch-panel .panel-resize-bottom").boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y - 150, { steps: 10 });
    await page.mouse.up();
    const watchBody = page.locator("#watch-panel .panel-body");
    const scrolled = await watchBody.evaluate((body) => (body.scrollTop = body.scrollHeight - body.clientHeight));
    expect(scrolled).toBeGreaterThan(0);
    await page.setViewportSize({ width: 1279, height: 720 });
    await expect.poll(() => watchBody.evaluate((body) => body.scrollTop)).toBe(scrolled);
});

test("a panel can be dragged into the bottom corner, over the lights, and up to the navbar", async ({ beeb, page }) => {
    const panel = page.locator("#watch-panel");
    const dragHeaderTo = async (x, y) => {
        const grab = await page.locator("#watch-panel .panel-title").boundingBox();
        await page.mouse.move(grab.x + 5, grab.y + 5);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 10 });
        await page.mouse.up();
        return panel.boundingBox();
    };
    await page.setViewportSize({ width: 1280, height: 720 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("watches");
    const corner = await dragHeaderTo(1279, 719);
    expect(corner.x + corner.width).toBe(1280);
    expect(corner.y + corner.height).toBe(720);
    const lights = await page.locator("#leds").boundingBox();
    const overLights = await dragHeaderTo(20, 719);
    expect(overLights.x).toBe(0);
    expect(overLights.y + overLights.height).toBeGreaterThan(lights.y);
    const navbar = await page.locator("#header-bar").boundingBox();
    const top = await dragHeaderTo(640, 0);
    expect(top.y).toBe(navbar.y + navbar.height);
});

test("the disc surface fits its panel without scrolling, at the size it opens at and after a resize", async ({
    beeb,
    page,
}) => {
    const fit = () =>
        page.evaluate(() => {
            const body = document.querySelector("#disc-panel .panel-body");
            return {
                overflow: body.scrollHeight - body.clientHeight,
                disc: document.getElementById("disc-surface").getBoundingClientRect().width,
                statusLines: [...body.querySelectorAll(".disc-status")].map((line) => line.offsetHeight),
            };
        });
    // Shorter than the panel's natural height, so the disc has to give up height to fit.
    await page.setViewportSize({ width: 1280, height: 600 });
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("disc");
    const opened = await fit();
    expect(opened.overflow).toBeLessThanOrEqual(0);
    const handle = await page.locator("#disc-panel .panel-resize-bottom").boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y - 120, { steps: 10 });
    await page.mouse.up();
    const shorter = await fit();
    expect(shorter.overflow).toBeLessThanOrEqual(0);
    expect(shorter.disc).toBeLessThan(opened.disc);
    expect(shorter.statusLines).toEqual(opened.statusLines);
});

test("the disc surface panel keeps its size as the hover readout comes and goes", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    await beeb.togglePanel("disc");
    const panel = page.locator("#disc-panel");
    const hoverText = page.locator("#disc-hover-what");
    const before = await panel.boundingBox();
    const surface = await page.locator("#disc-overlay").boundingBox();
    await page.mouse.move(surface.x + surface.width / 2, surface.y + 30);
    await expect(hoverText).not.toBeEmpty();
    expect(await panel.boundingBox()).toEqual(before);
    await page.mouse.move(100, 300);
    await expect(hoverText).toBeEmpty();
    expect(await panel.boundingBox()).toEqual(before);
});

test("every display mode on the bar can be picked", async ({ beeb, page }) => {
    await beeb.open();
    await beeb.expectScreenText(">");
    const modes = await page
        .locator("#display-mode [data-mode]")
        .evaluateAll((els) => els.map((el) => el.dataset.mode));
    expect(modes).not.toEqual([]);
    for (const mode of modes) {
        // Picking a mode compiles its shaders under software GL, which blocks
        // the page well past the action default on a slow machine; the next
        // action would otherwise pay for it.
        const before = await beeb.cycles();
        await page.click(`#display-mode [data-mode="${mode}"]`, { timeout: ShaderCompileBudgetMs });
        await expect(page.locator("#display-mode .active")).toHaveAttribute("data-mode", mode, {
            timeout: ShaderCompileBudgetMs,
        });
        await beeb.expectRunningPast(before, ShaderCompileBudgetMs);
    }
    await beeb.expectScreenText(">");
});

test("a link that boots a disc from Bitshifters without naming a model comes up on the machine it needs", async ({
    beeb,
    page,
}) => {
    const served = "https://bitshifters.github.io/content/bs-paradroid.ssd";
    await page.route(served, (route) =>
        route.fulfill({ path: "public/discs/elite.ssd", contentType: "application/octet-stream" }),
    );
    await beeb.open("?disc=bitshifters:bs-paradroid.ssd&autoboot");
    await expect(page.locator(".toast")).toContainText("Switched to a BBC Master 128 for Paradroid");
    await expect(page).toHaveURL(/model=Master/);
    await expect(page).toHaveURL(/autoboot/);
    expect(await page.evaluate(() => window.processor.model.isMaster)).toBe(true);
    await beeb.expectDrive0("bs-paradroid.ssd");
    // The stand-in is Elite, whose loader refuses a Master: only a boot gets it to say so.
    await beeb.expectScreenText("This program is only suitable for a BBC Micro");
});

test("a pause, turbo and an error that stops the machine are noted", async ({ beeb, page }) => {
    const noted = [];
    page.on("console", (message) => noted.push(message.text()));
    await beeb.open();
    await beeb.expectScreenText(">");
    await page.evaluate(() => (window.stop(false), window.go()));
    await page.evaluate(() => {
        window.processor.execute = () => {
            throw new Error("a fault for the test");
        };
    });
    await expect.poll(() => beeb.problems).toEqual(["exception: a fault for the test"]);
    beeb.problems.length = 0;
    // Turbo comes last: flat out, the machine leaves the page no time to answer an evaluate.
    await page.keyboard.press("Alt+T");
    await expect
        .poll(() => noted.filter((text) => /^event noted: (feature_used feature=(pause|turbo)|js_error)/.test(text)))
        .toEqual([
            "event noted: feature_used feature=pause action=enter",
            "event noted: feature_used feature=pause action=leave",
            expect.stringMatching(/^event noted: js_error where=loop message="a fault for the test"/),
            "event noted: feature_used feature=turbo action=enter",
        ]);
});

test("the site names the media in the URL, notes each load, and keeps the CMOS and the browser's discs", async ({
    beeb,
    page,
}) => {
    const noted = [];
    page.on("console", (message) => noted.push(message.text()));
    await beeb.open("?disc1=local:mine.ssd");
    await beeb.expectScreenText(">");
    expect(await page.evaluate(() => localStorage.getItem("disc_mine.ssd"))).toBeTruthy();
    await page.keyboard.press("Alt+M");
    await page.keyboard.type("welcome");
    await expect(page.getByRole("button", { name: /^Boot Welcome/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/disc1=Welcome\.ssd&autoboot/);
    await expect
        .poll(() => noted.filter((text) => text.startsWith("event noted: media_load")))
        .toEqual([
            expect.stringContaining("media_source=browser kind=disc slot=drive0 entry=url ref=browser result=loaded"),
            expect.stringContaining("media_source=builtin kind=disc slot=drive0 entry=list ref=Welcome.ssd"),
        ]);
    await page.evaluate(() => window.processor.cmos.save());
    expect(await page.evaluate(() => localStorage.getItem("cmosRam"))).toBeTruthy();
});

test("a program that writes to a VideoNuLA the machine lacks is told so, and Fit one restarts with one", async ({
    beeb,
    page,
}) => {
    const noted = [];
    page.on("console", (message) => noted.push(message.text()));
    await beeb.open(`?autotype=${encodeURIComponent("?&FE23=&0F:?&FE23=&00\n")}`);
    const notice = page.locator(".toast", { hasText: "VideoNuLA" });
    await expect(notice).toContainText("This program tried to use a VideoNuLA, which isn't fitted.");
    await notice.locator(".toast-action").click();
    await expect(page).toHaveURL(/hasVideoNula/);
    await beeb.expectScreenText("BASIC");
    expect(await page.evaluate(() => window.processor.video.ula.hasVideoNula)).toBe(true);
    await expect
        .poll(() => noted.filter((text) => text.startsWith("event noted: feature_used")))
        .toEqual([expect.stringContaining("action=missing"), expect.stringContaining("action=fitted")]);
});

const drawnSoFar = (rgbBits) => {
    const { video } = window.processor;
    video.renderPending();
    return video.fb32.some((pixel) => (pixel & rgbBits) !== 0);
};

for (const [wasm, drain] of [
    ["on", "wasm"],
    ["switched off", "js"],
]) {
    test(`with WebAssembly ${wasm}, the bitmap modes are drawn by the ${drain} drain`, async ({ beeb, page }) => {
        if (drain === "js") await page.addInitScript(() => delete globalThis.WebAssembly);
        const logged = [];
        page.on("console", (message) => logged.push(message.text()));
        await beeb.open(`?autotype=${encodeURIComponent("MODE 1\n")}`);
        await expect.poll(() => page.evaluate((at) => window.processor?.readmem(at), OsScreenMode)).toBe(1);
        const modeSetFrame = await page.evaluate(() => window.processor.video.frameCount);
        await expect
            .poll(() => page.evaluate(() => window.processor.video.frameCount))
            .toBeGreaterThanOrEqual(modeSetFrame + FramesToClearModeSeven);
        expect(await page.evaluate(() => window.processor.video.drain.kind)).toBe(drain);
        await expect.poll(() => page.evaluate(drawnSoFar, RgbBits)).toBe(true);
        expect(logged.some((text) => text.includes("video drain falls back to JavaScript"))).toBe(drain === "js");
    });

    test(`with WebAssembly ${wasm}, the MODE 7 boot screen is painted by the ${drain} drain`, async ({
        beeb,
        page,
    }) => {
        if (drain === "js") await page.addInitScript(() => delete globalThis.WebAssembly);
        await beeb.open();
        await beeb.expectScreenText("BASIC");
        expect(await page.evaluate(() => window.processor.video.drain.kind)).toBe(drain);
        await expect.poll(() => page.evaluate(drawnSoFar, RgbBits)).toBe(true);
    });
}

for (const [where, viewport] of [
    ["a desktop", { width: 1280, height: 800 }],
    ["a phone", { width: 412, height: 915 }],
]) {
    test(`rewind opens in front of the media window and goes back to the moment chosen, on ${where}`, async ({
        beeb,
        page,
    }) => {
        await page.setViewportSize(viewport);
        await beeb.open();
        await beeb.expectScreenText(">");
        await beeb.runFor(RewindHistoryMs);
        await page.keyboard.press("Alt+M");
        await expect(page.locator("#media-panel")).toBeVisible();
        // Gives the keyboard back from the search box the media window focuses; Escape there would close the window.
        await page.evaluate(() => document.activeElement.blur());
        await page.keyboard.press("Alt+W");
        await expect(page.locator("#media-panel")).toBeVisible();
        const rewind = page.locator("#rewind-panel");
        await expect(rewind).toBeVisible();
        const onTop = await rewind.evaluate((panel) => {
            const box = panel.getBoundingClientRect();
            return panel.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        });
        expect(onTop).toBe(true);
        const before = await beeb.expectHeld();
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.press("Enter");
        await expect(rewind).toBeHidden();
        const after = await beeb.cycles();
        expect(after).toBeLessThan(before);
        await beeb.expectRunningPast(after);
    });
}
