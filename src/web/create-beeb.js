import { Boot } from "./autoboot.js";
import { buildMachine, TopLevelOptions } from "./build-machine.js";
import { BuiltInFiles } from "./built-in-files.js";
import { setAssetBase } from "../loader.js";
import { DefaultModel, findModel, legacyModel } from "../models.js";

// Through a name, which Vite leaves alone (it would make a literal one an asset URL of its own) and webpack is told to.
const PublicFolder = "../../public/";
const DefaultAssets = new URL(/* webpackIgnore: true */ PublicFolder, import.meta.url).href;
export const CreateBeebOptions = [...TopLevelOptions, "media", "boot", "text", "start", "audio", "assets", "signal"];
export const MediaOptions = ["disc1", "disc2", "tape", "basic", "mmc"];

/**
 * Each stable Link parameter (docs/embedding.md) and the `createBeeb` options that do what it does, none for those
 * that are the page's or the player's own.
 */
export const LinkOptions = Object.freeze({
    disc: ["media.disc1"],
    disc1: ["media.disc1"],
    disc2: ["media.disc2"],
    tape: ["media.tape"],
    mmc: ["media.mmc"],
    loadBasic: ["media.basic"],
    embedBasic: ["media.basic"],
    model: ["model"],
    autoboot: ["boot"],
    autochain: ["boot"],
    autorun: ["boot"],
    autotype: ["boot", "text"],
    coProcessor: ["fittings.tube"],
    rom: ["fittings.extraRoms"],
    "rom.N": ["fittings.bankRoms"],
    "KEY.x": ["input.keymap"],
    "GP.x": ["input.gamepad"],
    keyLayout: ["input.keyLayout"],
    displayMode: ["display.mode"],
    noseek: ["sound.discNoise"],
    mute: ["sound.muted"],
    embed: [],
    start: [],
    attribution: [],
});

// The base the page's machines load their built-in files from, once one has been asked for, and the files that a page
// naming none finds where its bundler put them.
let pageAssets = null;
let pageFiles = null;

function useAssets(assets) {
    const asked = assets == null ? null : new URL(String(assets).replace(/\/?$/, "/"), document.baseURI).href;
    if (pageAssets && asked && asked !== pageAssets)
        throw new Error(`This page's machines load their assets from ${pageAssets}, so cannot load them from ${asked}`);
    if (!pageAssets) {
        pageAssets = asked ?? DefaultAssets;
        pageFiles = asked ? {} : BuiltInFiles;
    }
    setAssetBase(pageAssets, pageFiles);
}

const given = (options) => Object.fromEntries(Object.entries(options ?? {}).filter(([, value]) => value != null));

/** `model`, a model or its name, as the model and the fittings an older name brings with it. */
function machineFor(model) {
    if (typeof model !== "string") return { model, fittings: {} };
    const legacy = legacyModel(model);
    const found = findModel(legacy?.model ?? model);
    if (!found) throw new Error(`There is no model called "${model}"`);
    return { model: found, fittings: legacy?.fittings ?? {} };
}

const nameOf = (source) => (typeof source === "string" ? source : source.name);

/** Loads each of `media` into `beeb`, a failure being a `mediaerror` and not stopping the rest. */
function loadMedia(beeb, { disc1, disc2, tape, basic }) {
    const loads = [];
    const load = (description, loading) =>
        loads.push(loading().catch((error) => beeb.onLoadFailure(description, error)));
    if (disc1) load(`disc ${nameOf(disc1)}`, () => beeb.media.loadDisc(disc1, { drive: 0 }));
    if (disc2) load(`disc ${nameOf(disc2)}`, () => beeb.media.loadDisc(disc2, { drive: 1 }));
    if (tape) load(`tape ${nameOf(tape)}`, () => beeb.media.loadTape(tape));
    if (basic)
        load(basic.ref ? `BASIC program ${basic.ref}` : "the BASIC program", () =>
            beeb.media.loadBasic(basic, { run: !!basic.run }),
        );
    return Promise.all(loads);
}

/**
 * Builds a BBC Micro on `canvas`, loads its ROMs and `media`, boots it as `boot` says and, unless `start` is false,
 * starts it running. docs/embedding.md describes each option. What the machine says before this resolves is
 * dispatched on it in a task after, so a listener added once it resolves hears it. It rejects, having destroyed what
 * it built, when a ROM will not load, or with `signal`'s reason when that is aborted before it resolves.
 *
 * @returns {Promise<import("./beeb.js").Beeb>}
 */
export async function createBeeb({
    model,
    media,
    boot,
    text,
    start,
    audio,
    assets,
    fittings,
    sound,
    signal,
    ...options
} = {}) {
    model ??= DefaultModel.name;
    media ??= {};
    boot ??= Boot.none;
    text ??= "";
    start ??= true;
    const unknown = Object.keys(options).filter((key) => !CreateBeebOptions.includes(key));
    const unknownMedia = Object.keys(media).filter((key) => !MediaOptions.includes(key));
    if (unknown.length) throw new Error(`Unknown createBeeb options: ${unknown.join(", ")}`);
    if (unknownMedia.length) throw new Error(`Unknown media: ${unknownMedia.join(", ")}`);
    const machine = machineFor(model);
    signal?.throwIfAborted();
    useAssets(assets);
    const { beeb, releaseReports } = buildMachine(
        {
            ...options,
            model: machine.model,
            fittings: { ...machine.fittings, ...given(fittings) },
            sound: audio ? { ...sound, audio } : sound,
        },
        { holdReports: true },
    );
    const destroy = () => beeb.destroy();
    signal?.addEventListener("abort", destroy);
    try {
        await beeb.initialise({ mmcImage: media.mmc });
        await loadMedia(beeb, media);
        signal?.throwIfAborted();
        beeb.boot(boot, { text });
        if (start) beeb.start();
    } catch (error) {
        beeb.destroy();
        signal?.throwIfAborted();
        throw error;
    } finally {
        signal?.removeEventListener("abort", destroy);
    }
    setTimeout(releaseReports);
    return beeb;
}
