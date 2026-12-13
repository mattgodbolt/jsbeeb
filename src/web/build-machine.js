import { AccessibilitySwitches } from "./accessibility-switches.js";
import { AnalogueInputs, MicrophoneEvent } from "./analogue-inputs.js";
import { AudioHandler, AudioStateEvent } from "./audio-handler.js";
import { Autoboot } from "./autoboot.js";
import { Display, MissingVideoNulaNotice, NulaOverCompositeNotice } from "./display.js";
import { Drives } from "./drives.js";
import { EmulationLoop, TickEvent } from "./emulation-loop.js";
import { KeyboardSetup } from "./keyboard-setup.js";
import { fittingsFor, Machine } from "./machine.js";
import { Beeb, LoadFailureEvent } from "./beeb.js";
import { MediaLoader } from "./media-loader.js";
import { SpeechOutput } from "./speech-output.js";
import { DisplayMode } from "./canvas.js";
import { GamePad } from "./gamepads.js";
import { addArchiveFetchers } from "../archive-fetchers.js";
import { DefaultAudioOutput, isAudioOutput } from "../audio-output.js";
import { DefaultStationId } from "../econet.js";
import { KeyLayout } from "../keymap.js";
import { Printer } from "../printer.js";
import { NoticeEvent } from "../notice.js";
import { DriveTracks } from "../url-params.js";

// Firefox reports a context suspended that will play without a gesture, so its status is read a little later.
const AudioStatusDelayMs = 1000;
// Some browsers only give the microphone a running context after the page has loaded.
const MicrophoneSetupDelayMs = 1000;

// What each group of options may hold, and what it holds when not given; an undefined default is worked out later.
export const OptionGroups = {
    fittings: {
        tube: false,
        music5000: false,
        teletextAdaptor: false,
        amxMouse: false,
        videoNula: false,
        econet: null,
        midi: null,
        vdfs: undefined,
        extraRoms: undefined,
        bankRoms: undefined,
    },
    input: {
        target: undefined,
        monitor: undefined,
        imeResetField: null,
        keyLayout: KeyLayout.physical,
        keymap: Object.freeze([]),
        keepKeys: undefined,
        keepShortcuts: undefined,
        shortcuts: Object.freeze([]),
        gamepad: undefined,
        gamepads: undefined,
        mouseJoystick: false,
        microphoneChannel: undefined,
    },
    display: { mode: DisplayMode.rgb, replaceCanvas: false, crop: null },
    sound: { output: DefaultAudioOutput, speakerAmount: 1, muted: false, discNoise: true, audio: undefined },
    drives: { tracks: Object.freeze([DriveTracks.auto, DriveTracks.auto]) },
    cmos: { store: null, initial: null },
    tuning: {
        cpuMultiplier: 1,
        tubeCpuMultiplier: undefined,
        videoCyclesBatch: undefined,
        gl: true,
        lowLatency: true,
        fakeVideo: false,
        frameSkip: 0,
        fastTape: false,
        audioLatencyMs: undefined,
        audioFilter: Object.freeze({}),
        statsNode: null,
    },
};
const EconetDefaults = { stationId: DefaultStationId };
const MidiDefaults = { address: undefined, interrupt: undefined, output: undefined };
export const TopLevelOptions = ["canvas", "model", "archives", "loadWhileHidden", ...Object.keys(OptionGroups)];

/** `given` over `defaults`, an undefined or null value taking the default; a key `defaults` lacks is an error. */
function withDefaults(name, given, defaults) {
    const unknown = Object.keys(given).filter((key) => !Object.hasOwn(defaults, key));
    if (unknown.length) throw new Error(`Unknown ${name} options: ${unknown.join(", ")}`);
    return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, given[key] ?? value]));
}

/** The options with every group filled in, a fitting with options of its own included. */
function resolveOptions(options) {
    const unknown = Object.keys(options).filter((key) => !TopLevelOptions.includes(key));
    if (unknown.length) throw new Error(`Unknown buildMachine options: ${unknown.join(", ")}`);
    const groups = Object.fromEntries(
        Object.entries(OptionGroups).map(([name, defaults]) => [
            name,
            withDefaults(name, options[name] ?? {}, defaults),
        ]),
    );
    const { sound, drives, input } = groups;
    if (!isAudioOutput(sound.output)) throw new Error(`Unknown sound.output: ${sound.output}`);
    if (![0, 1].every((drive) => Object.values(DriveTracks).includes(drives.tracks[drive])))
        throw new Error(`drives.tracks needs a DriveTracks for each drive, not ${JSON.stringify(drives.tracks)}`);
    if (input.gamepad !== undefined && !(input.gamepad instanceof GamePad))
        throw new Error("input.gamepad must be a GamePad");
    const { econet, midi } = groups.fittings;
    groups.fittings.econet = econet && withDefaults("fittings.econet", econet, EconetDefaults);
    groups.fittings.midi = midi && withDefaults("fittings.midi", midi, MidiDefaults);
    return {
        canvas: options.canvas,
        model: options.model,
        archives: options.archives ?? true,
        loadWhileHidden: options.loadWhileHidden ?? true,
        ...groups,
    };
}

/**
 * @typedef {object} BuiltMachine
 * @property {Display} display
 * @property {HTMLCanvasElement} screenCanvas the canvas the picture is on, which may not be the one given
 * @property {object} video
 * @property {AudioHandler} audioHandler
 * @property {object} processor
 * @property {EmulationLoop} loop
 * @property {import("./keyboard.js").Keyboard} keyboard
 * @property {Drives} drives
 * @property {MediaLoader} media with its `slots`, which is `beeb.loader`
 * @property {AnalogueInputs} inputs which offers each click on the screen as a ScreenClickEvent
 * @property {Printer} printer
 * @property {SpeechOutput} speechOutput
 * @property {Beeb} beeb the whole machine, with `initialise()`, `boot()`, `start()`, `pause()`, `reset()`,
 *   `saveSnapshot()`, `loadSnapshot()` and `destroy()`, and its `keyboard` and `media` facets. It dispatches
 *   NoticeEvent, MachineErrorEvent, LoadFailureEvent, AudioStateEvent, LightsEvent, ResetEvent and MicrophoneEvent
 * @property {() => void} onAnyKeyDown for another keyboard (the on-screen one) to call on each key down, as the
 *   machine's own does, to wake the sound and the microphone
 * @property {() => void} dispose the same as `beeb.destroy()`
 */

/**
 * Builds the running machine on a canvas: the picture, the sound, the processor with everything bolted to it, the
 * loop that runs it in real time, its keyboard and analogue inputs, and its drives and media. It touches no page
 * element but those it is given, and no storage but what `cmos.store` gives; what it has to say is dispatched on
 * `beeb`, what it said while being built in a microtask after it returns, so a listener added straight away hears
 * it. `beeb.initialise()` loads its ROMs and media, `beeb.boot()` boots it, and `beeb.start()` runs it.
 *
 * `dispose()` removes its listeners on the page, the keyboard target and the monitor; lets go of a pointer lock and the
 * microphone; closes its audio contexts, unless they are a shared `sound.audio`'s, which the page closes; clears its
 * timers, a paste being typed and the canvas's GL objects; puts back the canvas if a 2D copy took its place and no
 * other machine is on that; stops its speech; and falls silent, so a load or set-up still in flight puts nothing in
 * and says nothing. A build that throws
 * part way releases what it had built before the error goes on.
 *
 * Only `canvas` and `model` are needed. Each group's options are optional, null is the same as leaving one out, and a
 * key a group does not have throws. A canvas that takes the keys keeps the tabindex it is given.
 *
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas the screen
 * @param {object} options.model the machine, from models.js
 * @param {object} [options.fittings] what is fitted: `tube` (none by default; true for the co-processor sold for the
 *   model, or a CoProcessor); `music5000`, `teletextAdaptor`, `amxMouse` and `videoNula` (booleans, off by default);
 *   `econet` (`{ stationId }`), `midi` (`{ address, interrupt, output }`, a MidiInterrupt and a MidiOutput, whose bytes
 *   are timed from the start of each tick) and `vdfs` (the folder VDFS serves), each null when not fitted;
 *   `extraRoms` (ROM names) and `bankRoms` (`{ bank, rom }` for named banks); one the model cannot take (a
 *   co-processor, or what goes on a 1MHz bus) is left off
 * @param {object} [options.input] `target`, where keys and pastes are listened for (the screen, given a tabindex if it
 *   has none), and focused by a press on the monitor unless it is the document or the body; `monitor`, whose mouse
 *   events reach the machine (the screen); `imeResetField` (see KeyboardSetup); `keyLayout`, a KeyLayout (physical);
 *   `keymap`, `{ host, key }` binding a host key (as `hostKeyCodes` names it) to a key of the machine's (`BBC` or
 *   `ATOM` names it) over the layout (none); `shortcuts`, `{ key, run(shift) }` run on Alt and a `keyCodes` key
 *   (none); `keepKeys` and `keepShortcuts`, selectors for where focus leaves the keys to the page and stops the
 *   shortcuts running (the page's text fields); `gamepad`, a GamePad (one of its own); `gamepads`, a function
 *   giving the gamepads to read (`navigator.getGamepads()`'s); `mouseJoystick` (off); `microphoneChannel`, 0 to 3
 *   (none)
 * @param {object} [options.display] `mode`, a DisplayMode (rgb); `replaceCanvas`, whether a 2D fallback may draw on a
 *   copy put in the canvas's place (no); `crop`, `{ left, top, right, bottom }`, the framebuffer pixels left off each
 *   side (none)
 * @param {object} [options.sound] `output`, an AudioOutputs (the speaker); `speakerAmount` (1); `muted`, making no
 *   audio context (no); `discNoise` (on); `audio`, a BeebAudio shared with other machines (one of its own)
 * @param {object} [options.drives] `tracks`, each drive's 40/80 switch, a DriveTracks (auto)
 * @param {object} [options.cmos] `store`, `{ load, save }` keeping the CMOS between pages, `load` giving the store of
 *   the chip the model has (a Compact's EEPROM as `EepromStorageFormat` parses it), in memory when null; `initial`,
 *   CMOS bytes for when the store holds none, as `cmosFor` in machine-spec.js numbers them (none)
 * @param {boolean} [options.archives] whether `sth:`, `hfe:` and `bitshifters:` references load from the public
 *   archives (they do)
 * @param {boolean} [options.loadWhileHidden] whether the machine runs on in a hidden page if a disc or tape motor was
 *   on when it was hidden (it does)
 * @param {object} [options.tuning] debugging and performance settings, not part of the kept API
 * @param {object} [hold]
 * @param {boolean} [hold.holdReports] keeps what it says until `releaseReports()` is called, rather than a microtask
 * @returns {BuiltMachine & { releaseReports: () => void }}
 */
export function buildMachine(options, { holdReports = false } = {}) {
    const releases = [];
    let disposed = false;
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        for (const release of releases.reverse()) release();
    };
    let reportTo = null;
    const reported = [];
    const report = (event) => {
        if (disposed) return;
        if (reportTo) reportTo.dispatchEvent(event);
        else reported.push(event);
    };
    try {
        const parts = assemble({
            ...resolveOptions(options),
            report,
            onDispose: (release) => releases.push(release),
            dispose,
        });
        const releaseReports = () => {
            reportTo = parts.beeb;
            for (const event of reported.splice(0)) report(event);
        };
        if (!holdReports) queueMicrotask(releaseReports);
        return { ...parts, releaseReports, dispose: () => parts.beeb.destroy() };
    } catch (error) {
        dispose();
        throw error;
    }
}

function assemble({
    canvas,
    model,
    fittings,
    input,
    display: shown,
    sound,
    drives: drivesOptions,
    cmos,
    archives,
    loadWhileHidden,
    tuning,
    report,
    onDispose,
    dispose,
}) {
    const onNotice = (notice) => report(new NoticeEvent(notice));
    const onLoadFailure = (description, error) => report(new LoadFailureEvent({ description, error }));

    const later = (ms, callback) => {
        const timer = window.setTimeout(callback, ms);
        onDispose(() => window.clearTimeout(timer));
    };

    const { cpuMultiplier } = tuning;
    if (cpuMultiplier !== 1) console.log(`CPU multiplier set to ${cpuMultiplier}`);
    const cpuSpeed = model.cyclesPerSecond;
    const { keyLayout } = input;
    const gamepad = input.gamepad ?? new GamePad(model);

    const display = new Display({
        screenCanvas: canvas,
        model,
        mode: shown.mode,
        replaceCanvas: shown.replaceCanvas,
        tryGl: tuning.gl,
        lowLatency: tuning.lowLatency,
        fakeVideo: tuning.fakeVideo,
        hasVideoNula: fittings.videoNula,
        onMissingVideoNula: () => onNotice(MissingVideoNulaNotice),
        onNulaOverComposite: () => onNotice(NulaOverCompositeNotice),
        onNotice,
        frameSkip: tuning.frameSkip,
        crop: shown.crop,
    });
    onDispose(() => display.dispose());
    const { screenCanvas, video } = display;

    const audioHandler = new AudioHandler({
        onAudioState: (state, reason) => report(new AudioStateEvent({ state, reason })),
        onNotice,
        statsNode: tuning.statsNode,
        audioOutput: sound.output,
        audioFilterFreq: tuning.audioFilter.freq,
        audioFilterQ: tuning.audioFilter.q,
        speakerAmount: sound.speakerAmount,
        audioLatencyMs: tuning.audioLatencyMs,
        noSeek: !sound.discNoise,
        cpuSpeed,
        isAtom: model.isAtom,
        audioBoard: model.audioBoard,
        hasMusic5000: fittingsFor(model, fittings).hasMusic5000,
        muted: sound.muted,
        audio: sound.audio,
    });
    onDispose(() => audioHandler.dispose());
    later(AudioStatusDelayMs, () => audioHandler.checkStatus());

    const printer = new Printer();
    const accessibilitySwitches = new AccessibilitySwitches();
    const speechOutput = new SpeechOutput();
    onDispose(() => speechOutput.dispose());
    const machine = new Machine({
        model,
        fittings,
        keyLayout,
        keymap: input.keymap,
        gamepads: input.gamepads,
        cpuMultiplier,
        tubeCpuMultiplier: tuning.tubeCpuMultiplier,
        videoCyclesBatch: tuning.videoCyclesBatch,
        userPort: accessibilitySwitches.userPort,
        printer,
        speechOutput,
        video,
        audioHandler,
        gamepad,
        cmos,
        onNotice,
    });
    const { processor } = machine;

    const loop = new EmulationLoop({
        processor,
        display,
        audioHandler,
        gamepad,
        clocksPerSecond: (cpuMultiplier * cpuSpeed) | 0,
        cpuSpeed,
        fastTape: tuning.fastTape,
        audioStatsNode: tuning.statsNode,
        onNotice,
        loadWhileHidden,
    });
    onDispose(() => loop.dispose());
    const midiOutput = fittings.midi?.output;
    if (midiOutput)
        loop.addEventListener(TickEvent.type, () =>
            midiOutput.beginBatch(processor.scheduler.epoch, performance.now(), cpuSpeed, loop.isSpeedy()),
        );

    const keyTarget = input.target ?? screenCanvas;
    if (keyTarget === screenCanvas && !screenCanvas.hasAttribute("tabindex")) screenCanvas.tabIndex = 0;
    const onAnyKeyDown = () => {
        audioHandler.tryResume();
        inputs.ensureMicrophoneRunning();
    };
    const keyboardSetup = new KeyboardSetup({
        actions: {
            paste: (text) => keyboard.sendRawKeyboard(autoBoot.stringToMachineKeys(text), true),
            onAnyKeyDown,
        },
        accessibilitySwitches,
        processor,
        loop,
        keyLayout,
        target: keyTarget,
        imeResetField: input.imeResetField,
        keepKeys: input.keepKeys,
        keepShortcuts: input.keepShortcuts,
        shortcuts: input.shortcuts,
        onNotice,
    });
    onDispose(() => keyboardSetup.dispose());
    const { keyboard } = keyboardSetup;

    const windowListeners = new AbortController();
    onDispose(() => windowListeners.abort());
    const { signal } = windowListeners;
    window.addEventListener(
        "blur",
        () => {
            keyboard.clearKeys();
            loop.setEmulationLead(audioHandler.setWindowFocused(false));
        },
        { signal },
    );
    window.addEventListener("focus", () => loop.setEmulationLead(audioHandler.setWindowFocused(true)), { signal });

    const drives = new Drives({
        fdc: processor.fdc,
        hasDiscDrives: model.hasDiscDrives,
        driveTracks: drivesOptions.tracks,
        onNotice,
    });
    const media = new MediaLoader({
        processor,
        model,
        drives,
        onNotice,
        onLoadFailure,
    });
    onDispose(() => media.slots.dispose());
    if (archives) addArchiveFetchers(media);
    const autoBoot = new Autoboot({
        model,
        processor,
        sendKeys: (keysToSend, check) => keyboard.sendRawKeyboard(keysToSend, check),
    });

    const inputs = new AnalogueInputs({
        processor,
        screenCanvas,
        uncroppedPoint: (point) => display.uncroppedPoint(point),
        monitor: input.monitor ?? screenCanvas,
        keyTarget,
        getGamepads: machine.spec.getGamepads,
        audioHandler,
        onNotice,
        onMicrophone: (state, reason) => report(new MicrophoneEvent({ state, reason })),
    });
    onDispose(() => inputs.dispose());
    if (input.microphoneChannel !== undefined) later(MicrophoneSetupDelayMs, () => inputs.setupMicrophone());
    inputs.updateAdcSources(input.mouseJoystick, input.microphoneChannel);

    const beeb = new Beeb({
        machine,
        processor,
        model,
        loop,
        loader: media,
        autoBoot,
        audioHandler,
        keyboard,
        keyTarget,
        display,
        onLoadFailure,
        dispose,
    });

    return {
        display,
        screenCanvas,
        video,
        audioHandler,
        processor,
        loop,
        keyboard,
        drives,
        media,
        inputs,
        printer,
        speechOutput,
        beeb,
        onAnyKeyDown,
    };
}
