import { localStoragePersistence } from "../cmos.js";
import { DefaultStationId, stationProblem } from "../econet.js";
import { errorText } from "../notice.js";
import { EepromStorageFormat } from "../pcd8572.js";
import { notify } from "./reporting.js";

// Where keys are for the page, not the machine: the paste box, the media window's controls and panels' text fields.
export const PageKeepsKeys = "#paste-text, #media-panel, .panel-field";
// The media window's own shortcuts have to answer from inside it, or it cannot be re-aimed from
// the keyboard at all. The paste box keeps every key, because on a Mac Alt is Option and types
// an accented character rather than nothing.
export const PageKeepsShortcuts = "#paste-text";
export const inKeyboardSink = () => !!document.activeElement?.closest(PageKeepsKeys);

function stationFrom({ stationId = DefaultStationId }) {
    const problem = stationProblem(stationId);
    if (!problem) return stationId;
    notify({ message: `${problem}. Using ${DefaultStationId} instead.`, title: "Econet" });
    return DefaultStationId;
}

/**
 * The site's `buildMachine` options, less `canvas` and `model`: what `settings` and the URL's `parsedQuery` choose, and
 * what the page brings: its MIDI output, VDFS folder, the URL's banked ROMs and drive switches, its `audio`, the audio
 * chart's `statsNode`, the `storage` the CMOS is kept in, the URL's `keymap`, and in `page` the rest of `input`
 * (`target`, `monitor`, `imeResetField`, `gamepad`, `shortcuts`).
 */
export function machineOptions({
    settings,
    parsedQuery,
    bankRoms,
    driveTracks,
    midiOutput,
    vdfs,
    audio,
    statsNode,
    storage,
    keymap,
    page,
}) {
    return {
        fittings: {
            tube: settings.coProcessor,
            music5000: settings.hasMusic5000,
            teletextAdaptor: settings.hasTeletextAdaptor,
            amxMouse: settings.hasAmxMouse,
            videoNula: settings.hasVideoNula,
            econet: settings.hasEconet ? { stationId: stationFrom(parsedQuery) } : null,
            midi: settings.hasMidiInterface
                ? { address: settings.midiAddress, interrupt: settings.midiInterrupt, output: midiOutput }
                : null,
            vdfs,
            extraRoms: (parsedQuery.rom ?? []).filter(Boolean),
            bankRoms,
        },
        input: {
            ...page,
            keyLayout: settings.keyLayout,
            keymap,
            keepKeys: PageKeepsKeys,
            keepShortcuts: PageKeepsShortcuts,
            mouseJoystick: settings.mouseJoystickEnabled,
            microphoneChannel: settings.microphoneChannel,
        },
        display: { mode: settings.displayMode, replaceCanvas: true },
        sound: {
            output: settings.audioOutput,
            speakerAmount: settings.speakerAmount,
            muted: !!parsedQuery.mute,
            discNoise: !parsedQuery.noseek,
            audio,
        },
        drives: { tracks: driveTracks },
        archives: false,
        cmos: {
            store: localStoragePersistence(
                storage,
                (error) =>
                    notify({
                        message: `Settings changed with *CONFIGURE will not be kept (${errorText(error)}). Check that this site is allowed to store data, and that its storage is not full.`,
                        title: "Settings",
                        quietKey: "quietCmosSave",
                    }),
                settings.model.hasEeprom ? EepromStorageFormat : undefined,
            ),
        },
        tuning: {
            cpuMultiplier: parsedQuery.cpuMultiplier,
            tubeCpuMultiplier: settings.tubeCpuMultiplier,
            videoCyclesBatch: parsedQuery.videoCyclesBatch,
            gl: parsedQuery.glEnabled,
            lowLatency: parsedQuery.lowLatency,
            fakeVideo: !!parsedQuery.fakeVideo,
            frameSkip: parsedQuery.frameSkip,
            fastTape: !!parsedQuery.fasttape,
            audioLatencyMs: parsedQuery.audioLatencyMs,
            audioFilter: { freq: parsedQuery.audiofilterfreq, q: parsedQuery.audiofilterq },
            statsNode,
        },
    };
}
