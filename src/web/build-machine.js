import { AccessibilitySwitches } from "./accessibility-switches.js";
import { AnalogueInputs, MicrophoneEvent } from "./analogue-inputs.js";
import { AudioHandler, AudioStateEvent } from "./audio-handler.js";
import { Autoboot } from "./autoboot.js";
import { Display, MissingVideoNulaNotice, NulaOverCompositeNotice } from "./display.js";
import { Drives } from "./drives.js";
import { EmulationLoop } from "./emulation-loop.js";
import { KeyboardSetup } from "./keyboard-setup.js";
import { fittingsFor, Machine } from "./machine.js";
import { LoadFailureEvent, MachineOperations } from "./machine-operations.js";
import { MediaLoader } from "./media-loader.js";
import { SpeechOutput } from "./speech-output.js";
import { DefaultStationId } from "../econet.js";
import { Printer } from "../printer.js";
import { NoticeEvent } from "../notice.js";

// Firefox reports a context suspended that will play without a gesture, so its status is read a little later.
const AudioStatusDelayMs = 1000;
// Some browsers only give the microphone a running context after the page has loaded.
const MicrophoneSetupDelayMs = 1000;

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
 * @property {MediaLoader} media with its `slots`
 * @property {AnalogueInputs} inputs which offers each click on the screen as a ScreenClickEvent
 * @property {Printer} printer
 * @property {SpeechOutput} speechOutput
 * @property {MachineOperations} operations what is done to the machine as a whole: starting and booting it, resets,
 *   saving and restoring its state, and its lights; and where the machine says what it has to say, as a NoticeEvent,
 *   LoadFailureEvent, AudioStateEvent or MicrophoneEvent
 * @property {() => void} onAnyKeyDown for another keyboard (the on-screen one) to call on each key down, as the
 *   machine's own does, to wake the sound and the microphone
 * @property {() => void} dispose stops the machine for good and lets go of what its parts hold on the page (see
 *   buildMachine); a second call does nothing
 */

/**
 * Builds the running machine on a canvas: the picture, the sound, the processor with everything bolted to it, the
 * loop that runs it in real time, its keyboard and analogue inputs, and its drives and media. It touches no page
 * element but those it is given, and no storage but what `cmosStorage` gives; what it has to say is dispatched on
 * `operations`, what it said while being built in a microtask after it returns, so a listener added straight away hears
 * it. `operations.start()` starts it, `operations.boot()` boots it, and the loop's `go()` runs it.
 *
 * `dispose()` removes its listeners on the page, the keyboard target and the monitor; lets go of a pointer lock and
 * the microphone; closes its audio contexts; clears its timers, a paste being typed and the canvas's GL objects; puts
 * back the canvas if a 2D copy took its place; and falls silent, so a load or set-up still in flight puts nothing in
 * and says nothing. A build that throws part way releases what it had built before the error goes on.
 *
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas the screen; a fallback to a 2D canvas may put a copy in its place
 * @param {object} options.model the machine, from models.js
 * @param {import("./settings.js").Settings} options.settings the fittings, and the display, sound and key choices
 * @param {object} options.parsedQuery the URL's tuning and debug parameters (cpuMultiplier, glEnabled, mute, ...)
 * @param {() => Storage} options.cmosStorage where the CMOS is kept
 * @param {EventTarget} options.keyboardTarget where the machine's keys and pastes are listened for
 * @param {HTMLElement} [options.imeResetField] see KeyboardSetup
 * @param {HTMLElement} [options.monitor] the element whose mouse events reach the machine; the screen by default
 * @param {HTMLElement | null} [options.audioStatsNode] where the audio debug chart is drawn, if anywhere
 * @param {{ bank: number, rom: string }[]} [options.bankRoms] ROMs for named banks, from the URL
 * @param {string[]} options.driveTracks each drive's 40/80 switch, a DriveTracks
 * @param {import("./gamepads.js").GamePad} options.gamepad
 * @param {import("./midi-output.js").MidiOutput} options.midiOutput
 * @param {object | null} [options.vdfsStore] the folder VDFS serves, if any
 * @param {{ key: string, run: (shift: boolean) => void }[]} [options.shortcuts] see KeyboardSetup; none by default
 * @returns {BuiltMachine}
 */
export function buildMachine(options) {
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
        const parts = assemble({ ...options, report, onDispose: (release) => releases.push(release) });
        queueMicrotask(() => {
            reportTo = parts.operations;
            for (const event of reported.splice(0)) report(event);
        });
        return { ...parts, dispose };
    } catch (error) {
        dispose();
        throw error;
    }
}

function assemble({
    canvas,
    model,
    settings,
    parsedQuery,
    cmosStorage,
    keyboardTarget,
    imeResetField,
    monitor,
    audioStatsNode = null,
    bankRoms = [],
    driveTracks,
    gamepad,
    midiOutput,
    vdfsStore = null,
    shortcuts = [],
    report,
    onDispose,
}) {
    const onNotice = (notice) => report(new NoticeEvent(notice));
    const onLoadFailure = (description, error) => report(new LoadFailureEvent({ description, error }));

    const later = (ms, callback) => {
        const timer = window.setTimeout(callback, ms);
        onDispose(() => window.clearTimeout(timer));
    };

    const cpuMultiplier = parsedQuery.cpuMultiplier ?? 1;
    if (cpuMultiplier !== 1) console.log(`CPU multiplier set to ${cpuMultiplier}`);
    const cpuSpeed = model.cyclesPerSecond;
    const { keyLayout } = settings;

    const display = new Display({
        screenCanvas: canvas,
        model,
        mode: settings.displayMode,
        tryGl: parsedQuery.glEnabled ?? true,
        lowLatency: parsedQuery.lowLatency ?? true,
        fakeVideo: !!parsedQuery.fakeVideo,
        hasVideoNula: settings.hasVideoNula,
        onMissingVideoNula: () => onNotice(MissingVideoNulaNotice),
        onNulaOverComposite: () => onNotice(NulaOverCompositeNotice),
        onNotice,
        frameSkip: parsedQuery.frameSkip ?? 0,
    });
    onDispose(() => display.dispose());
    const { screenCanvas, video } = display;

    const audioHandler = new AudioHandler({
        onAudioState: (state, reason) => report(new AudioStateEvent({ state, reason })),
        onNotice,
        statsNode: audioStatsNode,
        audioOutput: settings.audioOutput,
        audioFilterFreq: parsedQuery.audiofilterfreq,
        audioFilterQ: parsedQuery.audiofilterq,
        speakerAmount: settings.speakerAmount,
        audioLatencyMs: parsedQuery.audioLatencyMs,
        noSeek: !!parsedQuery.noseek,
        cpuSpeed,
        isAtom: model.isAtom,
        audioBoard: model.audioBoard,
        hasMusic5000: fittingsFor(model, settings).hasMusic5000,
        muted: !!parsedQuery.mute,
    });
    onDispose(() => audioHandler.dispose());
    later(AudioStatusDelayMs, () => audioHandler.checkStatus());

    const printer = new Printer();
    const accessibilitySwitches = new AccessibilitySwitches();
    const speechOutput = new SpeechOutput();
    const machine = new Machine({
        model,
        settings,
        parsedQuery,
        keyLayout,
        cpuMultiplier,
        extraRoms: (parsedQuery.rom ?? []).filter(Boolean),
        bankRoms,
        stationId: parsedQuery.stationId ?? DefaultStationId,
        userPort: accessibilitySwitches.userPort,
        printer,
        vdfsStore,
        speechOutput,
        midiOutput,
        video,
        audioHandler,
        gamepad,
        cmosStorage,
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
        fastTape: !!parsedQuery.fasttape,
        audioStatsNode,
        onNotice,
    });
    onDispose(() => loop.dispose());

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
        target: keyboardTarget,
        imeResetField,
        shortcuts,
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
        driveTracks,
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
    const autoBoot = new Autoboot({
        model,
        processor,
        sendKeys: (keysToSend, check) => keyboard.sendRawKeyboard(keysToSend, check),
    });

    const inputs = new AnalogueInputs({
        processor,
        screenCanvas,
        monitor: monitor ?? screenCanvas,
        getGamepads: machine.spec.getGamepads,
        audioHandler,
        onNotice,
        onMicrophone: (state, reason) => report(new MicrophoneEvent({ state, reason })),
    });
    onDispose(() => inputs.dispose());
    if (settings.microphoneChannel !== undefined) later(MicrophoneSetupDelayMs, () => inputs.setupMicrophone());
    inputs.updateAdcSources(settings.mouseJoystickEnabled, settings.microphoneChannel);

    const operations = new MachineOperations({
        machine,
        processor,
        model,
        loop,
        media,
        autoBoot,
        audioHandler,
        onLoadFailure,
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
        operations,
        onAnyKeyDown,
    };
}
