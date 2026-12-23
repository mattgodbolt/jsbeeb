// The npm package as pages embed it: from a CDN, by a page with no build step on another origin, and built into
// examples/embed-vite by Vite with no configuration of its own.

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "@playwright/test";
import { build, createServer, preview } from "vite";

import { GlArgs } from "../../tools/chrome-gl.js";
import { RepoRoot } from "../helpers/repo-files.js";

// Builds the same two machines as examples/embed-vite, once the bundle has come from the CDN after the click.
const PageHtml = (bundle) => `<!doctype html>
<link rel="icon" href="data:," />
<button>Start</button>
<canvas></canvas>
<canvas></canvas>
<script type="module">
    document.querySelector("button").addEventListener("click", async () => {
        const { Boot, createAudio, createBeeb } = await import("${bundle}");
        const [first, second] = document.querySelectorAll("canvas");
        window.audio = createAudio();
        window.beebs = [
            await createBeeb({
                canvas: first,
                media: { disc1: new URL("boot.ssd", location.href).href },
                boot: Boot.disc,
                fittings: { music5000: true },
                audio: window.audio,
            }),
            await createBeeb({ canvas: second, model: "Master", audio: window.audio }),
        ];
    });
</script>`;

const ExecBootOption = 3;
const Disc = "boot.ssd";
const BootText = 'P."DISC "+"BOOTED"\rSOUND 1,-15,100,-1\r';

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
// One worker packs the package once for them all.
test.describe.configure({ mode: "default" });

const servers = [];
let scratch;
let cdnPageUrl;
let viteApp;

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

/** examples/embed-vite with the package installed in it, its dependencies being the checkout's own. */
function installExample(packageDir) {
    const app = path.join(scratch, "embed-vite");
    cpSync(path.join(RepoRoot, "examples/embed-vite"), app, { recursive: true });
    cpSync(packageDir, path.join(app, "node_modules/jsbeeb"), { recursive: true });
    const { dependencies } = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8"));
    for (const name of Object.keys(dependencies)) {
        const installed = path.join(app, "node_modules", name);
        mkdirSync(path.dirname(installed), { recursive: true });
        symlinkSync(path.join(RepoRoot, "node_modules", name), installed);
    }
    mkdirSync(path.join(app, "public"));
    writeFileSync(path.join(app, "public", Disc), bootDisc(BootText));
    // Chrome asks for one, and reports its absence as an error.
    writeFileSync(path.join(app, "public", "favicon.ico"), "");
    return app;
}

test.beforeAll(async () => {
    scratch = mkdtempSync(path.join(tmpdir(), "jsbeeb-packed-"));
    execFileSync("npm", ["pack", "--pack-destination", scratch], { cwd: RepoRoot, stdio: "pipe" });
    execFileSync("tar", ["xzf", readdirSync(scratch)[0]], { cwd: scratch });
    const packageDir = path.join(scratch, "package");
    const cdn = await serve(packageDir, { origin: "*" });
    const site = path.join(scratch, "site");
    mkdirSync(site);
    writeFileSync(path.join(site, "index.html"), PageHtml(`${cdn}bundle/web/index.js`));
    writeFileSync(path.join(site, Disc), bootDisc(BootText));
    cdnPageUrl = await serve(site, false);
    viteApp = installExample(packageDir);
});

test.afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
    rmSync(scratch, { recursive: true, force: true });
});

const screenOf = (page, index) =>
    page.evaluate(
        (index) => String.fromCharCode(...(window.beebs?.[index].memory.peekRange(0x7c00, 1000) ?? [])),
        index,
    );

/**
 * Starts the page at `url` with a click, and checks that its first machine boots the disc and sounds through both
 * worklets, that its second boots, and that the first runs on once the second is destroyed.
 */
async function expectTwoMachinesThenOne(page, url) {
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(message.text());
    });
    await page.addInitScript(() => {
        window.worklets = [];
        const Native = window.AudioWorkletNode;
        window.AudioWorkletNode = class extends Native {
            constructor(context, name, options) {
                super(context, name, options);
                window.worklets.push({ name, analyser: this.connect(context.createAnalyser()) });
            }
        };
    });
    await page.goto(url);
    await page.click("button");

    await expect.poll(() => screenOf(page, 0), { timeout: 30000 }).toContain("DISC BOOTED");
    await expect.poll(() => screenOf(page, 1)).toContain("BASIC");
    const loudest = () =>
        page.evaluate(() => {
            const samples = new Float32Array(2048);
            window.worklets
                .find(({ name }) => name === "sound-chip-processor")
                .analyser.getFloatTimeDomainData(samples);
            return Math.max(...samples) - Math.min(...samples);
        });
    await expect.poll(loudest, { message: "a tone from the first sound chip's worklet" }).toBeGreaterThan(0.01);
    expect(await page.evaluate(() => window.audio.state)).toBe("running");
    expect(await page.evaluate(() => window.worklets.map(({ name }) => name).sort())).toEqual([
        "music5000",
        "sound-chip-processor",
        "sound-chip-processor",
    ]);

    const cyclesBefore = await page.evaluate(() => {
        window.beebs[1].destroy();
        return window.beebs[0].cycles;
    });
    await expect.poll(() => page.evaluate(() => window.beebs[0].cycles)).toBeGreaterThan(cyclesBefore);
    expect(await page.evaluate(() => window.beebs.map(({ running }) => running))).toEqual([true, false]);
    expect(problems).toEqual([]);
}

test("a click on a plain page boots two machines from the package on another origin, and destroys one", async ({
    page,
}) => {
    await expectTwoMachinesThenOne(page, cdnPageUrl);
});

test("examples/embed-vite, as Vite builds it, boots two machines and destroys one", async ({ page }) => {
    await build({ root: viteApp, logLevel: "silent" });
    await expectTwoMachinesThenOne(page, `${await serve(path.join(viteApp, "dist"), false)}?disc=${Disc}`);
});

test("examples/embed-vite, as Vite serves it in development, boots two machines and destroys one", async ({ page }) => {
    const server = await createServer({ root: viteApp, logLevel: "silent", server: { host: "127.0.0.1", port: 0 } });
    servers.push(server);
    await server.listen();
    await expectTwoMachinesThenOne(page, `${server.resolvedUrls.local[0]}?disc=${Disc}`);
});
