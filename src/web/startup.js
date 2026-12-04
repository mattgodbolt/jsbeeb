import { BuiltInImages } from "./media-loader.js";
import { RunMode } from "./emulation-loop.js";
import { Boot } from "./autoboot.js";
import { bootModeOf, parseMediaParams, processAutobootParams } from "../url-params.js";

// What processAutobootParams says, or "" for a BASIC program that is its own boot.
const BootFromUrl = Object.freeze({
    "": Boot.none,
    none: Boot.none,
    boot: Boot.disc,
    chain: Boot.tapeChain,
    run: Boot.tapeRun,
    type: Boot.type,
});

function bootFromUrl(autoboot) {
    if (!Object.hasOwn(BootFromUrl, autoboot)) throw new Error(`Unknown autoboot: ${autoboot}`);
    return BootFromUrl[autoboot];
}

/**
 * What the URL asks the page to start with, on `model`.
 * @returns {{media: object, boot: string, autoType: string, bootMode: string, mayNeedAnotherModel: boolean,
 *   patch: string|undefined}} `media` is what `operations.start` loads, and `boot` a Boot; the rest is for
 *   `startAsTheUrlAsks`
 */
export function startupPlan(parsedQuery, model) {
    const { needsAutoboot, autoType } = processAutobootParams(parsedQuery);
    const { discImage, secondDiscImage, mmcImage } = parseMediaParams(parsedQuery);
    const { loadBasic, embedBasic, tape, patch } = parsedQuery;
    // A BASIC program in the URL is the boot, which basicNeedsRun says whether to run.
    const boot = bootFromUrl(loadBasic ? "" : needsAutoboot);
    return {
        media: {
            // Every built-in disc is a BBC one.
            discImage: discImage || (model.isAtom ? null : BuiltInImages[0].file),
            discImageInUrl: !!discImage,
            secondDiscImage: secondDiscImage || null,
            tape,
            mmcImage,
            loadBasic,
            embedBasic,
            basicNeedsRun: loadBasic !== undefined && needsAutoboot === "run",
        },
        boot,
        autoType,
        bootMode: bootModeOf(parsedQuery),
        mayNeedAnotherModel: boot === Boot.disc && !!discImage && !parsedQuery.model,
        patch,
    };
}

/**
 * Takes the started machine where the URL asked, unless its boot disc needs another machine first.
 * @param {ReturnType<typeof startupPlan>} plan
 * @param {object} deps
 * @param {Promise<object|null>|null} deps.bootDisc the description of the boot disc, when `plan.mayNeedAnotherModel`
 * @param {(details: {boot_mode: string, renderer: string}) => void} deps.noteStart
 * @returns {Promise<boolean>} false when the page is reloading as the machine its boot disc needs
 */
export async function startAsTheUrlAsks(
    plan,
    { bootDisc, machineSwitch, drive0, renderer, noteStart, operations, dbgr, snapshots, loop },
) {
    const disc = await bootDisc;
    if (
        disc &&
        !machineSwitch.satisfies(disc) &&
        (await machineSwitch.switchFor(disc, drive0, { boot: true, replace: true }))
    )
        return false;
    noteStart({ boot_mode: plan.bootMode, renderer });

    operations.boot(plan.boot, { text: plan.autoType });

    if (plan.patch) dbgr.setPatch(plan.patch);

    await snapshots.restorePendingState();

    if (loop.mode !== RunMode.debugging) loop.go();
    return true;
}

/** Wraps hosting a session so a machine paused when the host asked runs once the session has started. */
export const hostAndRun = (loop, host) => async (name) => {
    const session = await host(name);
    if (session) loop.go();
    return session;
};
