// The npm package as a CDN serves it, to a page with no build step on another origin.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "@playwright/test";
import { preview } from "vite";

import { GlArgs } from "../../tools/chrome-gl.js";
import { RepoRoot } from "../helpers/repo-files.js";

const PageHtml = (bundle) => `<!doctype html>
<link rel="icon" href="data:," />
<canvas></canvas>
<button>Start</button>
<script type="module">
    document.querySelector("button").addEventListener("click", async () => {
        const { AudioStateEvent, Boot, createAudio, createBeeb } = await import("${bundle}");
        window.audio = createAudio();
        window.audio.addEventListener(AudioStateEvent.type, ({ state }) => console.log(state));
        window.beeb = await createBeeb({
            canvas: document.querySelector("canvas"),
            media: { disc1: new URL("boot.ssd", location.href).href },
            boot: Boot.disc,
            fittings: { music5000: true },
            audio: window.audio,
        });
    });
</script>`;

const ExecBootOption = 3;

/** A DFS disc whose !BOOT types `text`. */
function bootDisc(text) {
    const disc = Buffer.alloc(0x300);
    disc.write("!BOOT  $", 0x008, "latin1");
    disc[0x105] = 8;
    disc[0x106] = (ExecBootOption << 4) | 3;
    disc[0x107] = 0x20;
    disc.writeUInt16LE(text.length, 0x10c);
    disc[0x10f] = 2;
    disc.write(text, 0x200, "latin1");
    return disc;
}

// Chrome lets sound start without a click given the suite's own switches, or any page.evaluate, which tracing makes.
test.use({ launchOptions: { args: GlArgs.software }, trace: "off" });

const servers = [];
let scratch;
let pageUrl;

async function serve(root, cors) {
    const server = await preview({
        configFile: false,
        root,
        logLevel: "silent",
        appType: "mpa",
        build: { outDir: "." },
        preview: { host: "127.0.0.1", port: 0, cors },
    });
    servers.push(server);
    return server.resolvedUrls.local[0];
}

test.beforeAll(async () => {
    scratch = mkdtempSync(path.join(tmpdir(), "jsbeeb-web-bundle-"));
    execFileSync("npm", ["pack", "--pack-destination", scratch], { cwd: RepoRoot, stdio: "pipe" });
    execFileSync("tar", ["xzf", readdirSync(scratch)[0]], { cwd: scratch });
    const cdn = await serve(path.join(scratch, "package"), { origin: "*" });
    const site = path.join(scratch, "site");
    mkdirSync(site);
    writeFileSync(path.join(site, "index.html"), PageHtml(`${cdn}bundle/web/index.js`));
    writeFileSync(path.join(site, "boot.ssd"), bootDisc('P."DISC "+"BOOTED"\rSOUND 1,-15,100,-1\r'));
    pageUrl = await serve(site, false);
});

test.afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
    rmSync(scratch, { recursive: true, force: true });
});

test("a click on a plain page boots a disc, with sound, from the package on another origin", async ({ page }) => {
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(message.text());
    });
    await page.addInitScript(() => {
        window.analysers = {};
        const Native = window.AudioWorkletNode;
        window.AudioWorkletNode = class extends Native {
            constructor(context, name, options) {
                super(context, name, options);
                window.analysers[name] = this.connect(context.createAnalyser());
            }
        };
    });
    await page.goto(pageUrl);
    const sounding = page.waitForEvent("console", (message) => message.text() === "running");
    await page.click("button");
    await sounding;

    const screen = () =>
        page.evaluate(() => String.fromCharCode(...(window.beeb?.memory.peekRange(0x7c00, 1000) ?? [])));
    await expect.poll(screen, { timeout: 30000 }).toContain("DISC BOOTED");
    const loudest = () =>
        page.evaluate(() => {
            const samples = new Float32Array(2048);
            window.analysers["sound-chip-processor"].getFloatTimeDomainData(samples);
            return Math.max(...samples) - Math.min(...samples);
        });
    await expect.poll(loudest, { message: "a tone from the sound chip's worklet" }).toBeGreaterThan(0.01);
    expect(await page.evaluate(() => window.audio.state)).toBe("running");
    expect(await page.evaluate(() => Object.keys(window.analysers).sort())).toEqual([
        "music5000",
        "sound-chip-processor",
    ]);
    expect(problems).toEqual([]);
});
