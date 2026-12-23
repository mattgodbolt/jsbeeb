import { version } from "../package.json";

import "bootswatch/dist/darkly/bootstrap.min.css";
import "./jsbeeb.css";

import { Debugger } from "./web/debug.js";
import { fillHelp, openHelpOnTheTabForNow } from "./web/help.js";
import { DebugMenu } from "./web/debug-menu.js";
import { PanelKeys } from "./web/panel-keys.js";
import { GamePad } from "./web/gamepads.js";
import { canChooseFolder, browserVdfsStore } from "./web/vdfs-folder.js";
import { attachBrowserVdfs, attachVdfsMenu } from "./web/vdfs-ui.js";
import { ServedMessage } from "./web/vdfs-notice.js";
import { attachDesktopVdfs, desktopVdfsStore, initialise as electron, isDesktopApp } from "./app/electron.js";
import { AudioWarning } from "./web/audio-warning.js";
import { answerMicrophone, answerNotices, reportLoadFailure } from "./web/reporting.js";
import { installIcons } from "./web/icons.js";
import { QuickSettings } from "./web/quick-settings.js";
import { toast } from "./web/toast.js";
import { registerServiceWorker } from "./web/install.js";
import { followMedia } from "./web/media-reports.js";
import { RecentMedia } from "./web/media-catalogue.js";
import { addBrowserDiscs } from "./web/local-disc.js";
import { addArchiveSources } from "./web/archive-sources.js";
import { GoogleDriveSource } from "./web/google-drive-source.js";
import { isSnapshotFile, SnapshotUI } from "./web/snapshot-ui.js";
import { DisplayMode, persistenceSettings } from "./web/canvas.js";
import { Layout } from "./web/layout.js";
import { LoopErrorEvent, PauseEvent, RunMode, TurboEvent } from "./web/emulation-loop.js";
import { buildMachine } from "./web/build-machine.js";
import { machineOptions } from "./web/machine-options.js";
import { InitialisedEvent, LoadFailureEvent } from "./web/beeb.js";
import { MicrophoneEvent, ScreenClickEvent } from "./web/analogue-inputs.js";
import { AudioStateEvent, createAudio } from "./web/audio-handler.js";
import { NoticeEvent } from "./notice.js";
import { SlotInstalledEvent } from "./web/media-slots.js";
import { Boot } from "./web/autoboot.js";
import { RunControls } from "./web/run-controls.js";
import { exposeConsoleSurface } from "./web/console-surface.js";
import { TouchKeyboard } from "./web/touch-keyboard.js";
import { labelPageShortcuts, pageShortcuts } from "./web/shortcuts.js";
import { FrontPanel } from "./web/front-panel.js";
import { UrlState } from "./web/url-state.js";
import { Modals } from "./web/modals.js";
import { Settings } from "./web/settings.js";
import { Config, RestartRequiredEvent } from "./web/config.js";
import { MidiOutput } from "./web/midi-output.js";
import { RewindUI } from "./web/rewind-ui.js";
import { ReplayHistory } from "./replay.js";
import { DiscVisualiser } from "./web/disc-visualiser.js";
import { MediaWindow } from "./web/media-window.js";
import { PanelArrangement } from "./web/floating-panel.js";
import { SysViaPanel } from "./web/sysvia-panel.js";
import { CrtcPanel } from "./web/crtc-panel.js";
import { UserViaPanel } from "./web/uservia-panel.js";
import { VideoUlaPanel } from "./web/video-ula-panel.js";
import { PagingPanel } from "./web/paging-panel.js";
import { BasicPanel } from "./web/basic-panel.js";
import { SoundChipPanel } from "./web/soundchip-panel.js";
import { FdcPanel } from "./web/fdc-panel.js";
import { machineMoment } from "./lockstep.js";
import { MachineSwitch } from "./web/machine-switch.js";
import { PageActions } from "./web/page-actions.js";
import { processDriveTrackParams } from "./url-params.js";
import { processInputParams, takenFromHostValues } from "./web/parameters.js";
import { hostKeyCodes } from "./keymap.js";
import { hostSession, joinLink, sessionRefusal, startSessionFromUrl } from "./web/shared-session.js";
import { gzipCodec } from "./archive.js";
import { SessionDialog } from "./web/session-dialog.js";
import { sessionPage } from "./web/session-page.js";
import { webRtcTransport } from "./web/session-transport.js";
import { createRendezvousClient } from "./web/rendezvous-client.js";
import { SymbolSets } from "./symbol-sets.js";
import { LabelFiles } from "./label-files.js";
import { loadData, setAssetBase } from "./loader.js";
import { Worklets } from "./web/worklets.js";
import soundChipWorklet from "./web/audio-renderer.js?worker&url";
import music5000Worklet from "./music5000-worklet.js?worker&url";
import { configureAnalytics, noteError, noteFeature, noteMachineStart, silenceAnalytics } from "./web/analytics.js";
import { answerMissingVideoNula, answerNulaOverComposite, VideoNulaFeature } from "./web/video-nula-notice.js";
import { BenchmarkPage } from "./web/benchmark-page.js";
import { hostAndRun, startAsTheUrlAsks, startupPlan } from "./web/startup.js";

const SymbolsBaseUrl = "https://bbc.xania.org/meta/symbols/";

// The site's build bundles the worklets from their source; the rest of public/ is served beside the page.
setAssetBase("", { [Worklets.soundChip.file]: soundChipWorklet, [Worklets.music5000.file]: music5000Worklet });

// ------------------------------------------------------------------------
// What the URL asked for.
// ------------------------------------------------------------------------

const urlState = new UrlState(window.location, window.history);
const parsedQuery = urlState.params;

const benchmarkPage = parsedQuery.benchmark ? new BenchmarkPage(parsedQuery.benchmark) : null;
if (benchmarkPage) silenceAnalytics();
configureAnalytics();
installIcons();
fillHelp();
labelPageShortcuts();
const { settings: driveTracks, warnings: driveTrackWarnings } = processDriveTrackParams(parsedQuery);
const midiOutput = new MidiOutput({
    select: document.getElementById("midi-output-select"),
    status: document.getElementById("midi-output-status"),
});

// ------------------------------------------------------------------------
// The pieces that exist before the machine: settings, screen, sound.
// ------------------------------------------------------------------------

const panelArrangement = new PanelArrangement(() => window.localStorage);
const panelKeys = new PanelKeys(panelArrangement);
const labelFiles = new LabelFiles({ load: loadData });
const dbgr = new Debugger({
    symbolSets: new SymbolSets({ baseUrl: new URL(SymbolsBaseUrl) }),
    labelFiles,
    keys: panelKeys,
    arrangement: panelArrangement,
    monitor: document.getElementById("cub-monitor"),
    // A saved breakpoint would take the CPU off its fast path and skew the numbers.
    breakpointStorage: benchmarkPage ? null : () => window.localStorage,
});

if (!window.isSecureContext)
    toast("Gamepads only work over https, so any joystick plugged in here is not seen.", {
        title: "Gamepads",
        quietKey: "quietInsecureGamepads",
    });

registerServiceWorker(window, { benchmark: !!benchmarkPage });

const settings = new Settings({ urlState });
const { model, hasVideoNula } = settings;
const plan = startupPlan(parsedQuery, model);
const gamepad = new GamePad(model);
const takenFromHost = takenFromHostValues(settings, parsedQuery);
const config = new Config(settings, midiOutput);

// Must come after we know the model, to validate names against those of the hardware.
const bankRoms = [];
const keymap = [];
const labelFileUrls = [];
const familyWarnings = processInputParams(parsedQuery, {
    machineKeys: model.keys,
    hostKeyCodes,
    keymap,
    gamepad,
    bankRoms,
    labelFiles: labelFileUrls,
});
// One at a time, so that they are in the URL's order, which says whose name an address takes.
(async () => {
    for (const { url, bank } of labelFileUrls) {
        try {
            await labelFiles.load(url, bank);
        } catch (error) {
            toast(error.message, { title: "Label files" });
        }
    }
})();
if (familyWarnings.length) {
    toast(`${familyWarnings.join(" ")} The key names and ROM banks are listed in the README.`, {
        title: "Parameters in the URL",
    });
}
if (driveTrackWarnings.length) {
    toast(`${driveTrackWarnings.join(" ")} Auto is in use instead; pick 40 or 80 on the drive in the media window.`, {
        title: "Disc drives",
    });
}

const audioStatsEl = document.getElementById("audio-stats");
if (audioStatsEl) audioStatsEl.hidden = !parsedQuery.audioDebug;
const audioWarning = new AudioWarning(document.getElementById("audio-warning"), () => audioHandler.tryResume());

new QuickSettings(settings);

// ------------------------------------------------------------------------
// The machine, the loop that runs it, and everything that feeds it.
// ------------------------------------------------------------------------

// Depends on the settings having applied the URL parameters.
const {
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
} = buildMachine({
    canvas: document.getElementById("screen"),
    model,
    ...machineOptions({
        settings,
        parsedQuery,
        bankRoms,
        driveTracks,
        midiOutput,
        vdfs: model.takesServiceRoms ? (desktopVdfsStore(parsedQuery) ?? browserVdfsStore(parsedQuery)) : null,
        audio: parsedQuery.mute ? undefined : createAudio(),
        statsNode: parsedQuery.audioDebug ? audioStatsEl : null,
        storage: () => window.localStorage,
        keymap,
        page: {
            target: document,
            monitor: document.getElementById("cub-monitor"),
            imeResetField: document.getElementById("ime-reset"),
            gamepad,
            shortcuts: pageShortcuts(() => ({ dbgr, loop, frontPanel, rewindUI, mediaWindow })),
        },
    }),
});
beeb.addEventListener(
    NoticeEvent.type,
    answerNotices({
        missingVideoNula: answerMissingVideoNula({ inSession: () => !!loop.lockstep, settings }),
        nulaOverComposite: answerNulaOverComposite({
            switchToRgb: () => settings.set({ displayMode: DisplayMode.rgb }),
        }),
    }),
);
beeb.addEventListener(LoadFailureEvent.type, ({ description, error }) => reportLoadFailure(description, error));
beeb.addEventListener(AudioStateEvent.type, ({ state, reason }) => audioWarning.show(state, reason));
beeb.addEventListener(
    MicrophoneEvent.type,
    answerMicrophone({
        showStatus: (status) => (document.getElementById("micPermissionStatus").textContent = status),
        turnOff: () => settings.set({ microphoneChannel: undefined }),
    }),
);
panelKeys.answerWhileStopped(document, loop);
const recentMedia = new RecentMedia(() => window.localStorage);
media.slots.addEventListener(SlotInstalledEvent.type, recentMedia.noteInstall);
beeb.addEventListener(InitialisedEvent.type, () => dbgr.setCpu(processor));
inputs.addEventListener(ScreenClickEvent.type, (click) => {
    const { x, y, mouseEvent } = click;
    const taken =
        mouseEvent.type === "contextmenu" ? dbgr.offerScreenByteAt(mouseEvent, x, y) : dbgr.showScreenByteAt(x, y);
    if (taken) click.preventDefault();
});
const speak = (enabled) => {
    speechOutput.enabled = enabled;
    if (enabled && typeof speechSynthesis === "undefined")
        toast("This browser has no speech synthesis, so speech output has nothing to speak with.", { title: "Speech" });
};
speak(settings.speechOutput);
settings.on("speechOutput", speak);
midiOutput.setInterfaceEnabled(processor.hasMidiInterface);
const notifyVdfs = (message, options = {}) => toast(message, { title: "VDFS", ...options });
if (processor.vdfs) {
    if (isDesktopApp()) {
        notifyVdfs(ServedMessage, { quietKey: "quietVdfs" });
        attachDesktopVdfs(processor.vdfs, { notify: notifyVdfs });
    } else {
        attachBrowserVdfs(processor.vdfs, {
            notify: notifyVdfs,
            offer: (message, label, run) => notifyVdfs(message, { action: { label, run } }),
        }).catch((error) => notifyVdfs(`The VDFS folder could not be set up (${error.message}).`));
    }
} else if (parsedQuery.vdfs && !model.takesServiceRoms) {
    notifyVdfs(`VDFS is not for the ${model.name}, so the folder is not being served.`);
}
panelArrangement.followMachine(() => machineMoment(processor));

loop.addEventListener(PauseEvent.type, () => noteFeature("pause", loop.isPaused() ? "enter" : "leave"));
loop.addEventListener(TurboEvent.type, () => noteFeature("turbo", loop.fastAsPossible ? "enter" : "leave"));
loop.addEventListener(LoopErrorEvent.type, ({ error }) => noteError("loop", error));
dbgr.attachLoop(loop);

new RunControls({ loop });

const modals = new Modals({ loop });
if (!isDesktopApp() && canChooseFolder() && model.takesServiceRoms)
    attachVdfsMenu({
        urlState,
        modals,
        serving: !!processor.vdfs,
        notify: notifyVdfs,
        hold: () => processor.vdfs?.hold(),
        release: () => processor.vdfs?.release({ changed: false }),
    });
openHelpOnTheTabForNow(() => loop.isPaused() || loop.mode === RunMode.debugging);

followMedia(media, urlState);
addBrowserDiscs(media);
addArchiveSources(media);
const googleDriveSource = new GoogleDriveSource({ media });
const machineSwitch = new MachineSwitch({ model, processor, fitted: takenFromHost, urlState, modals });
const snapshots = new SnapshotUI({
    beeb,
    processor,
    model,
    video,
    urlState,
    modals,
    loop,
});

const frontPanel = new FrontPanel({ model, printer, loop, beeb });

// ------------------------------------------------------------------------
// Rewind, the visualiser and the layout.
// ------------------------------------------------------------------------

const replayHistory = new ReplayHistory(processor);
const rewindUI = new RewindUI({ loop, history: replayHistory, arrangement: panelArrangement, beeb });
rewindUI.updateButtonState();
dbgr.attachStepBack(replayHistory);

const discVisualiser = new DiscVisualiser({ fdc: processor.fdc, arrangement: panelArrangement });
const mediaWindow = new MediaWindow({
    media,
    drives,
    processor,
    model,
    loop,
    visualiser: discVisualiser,
    autoboot: () => beeb.boot(Boot.disc),
    driveSource: googleDriveSource,
    machineSwitch,
    arrangement: panelArrangement,
    urlState,
    modals,
    recent: recentMedia,
    isSnapshotFile,
    loadSnapshot: (file, buffer) => snapshots.loadStateFromFile(file, buffer),
});

const layout = new Layout({
    screenCanvas,
    display,
    embed: !!parsedQuery.embed,
    sidebars: { left: parsedQuery.sbLeft, right: parsedQuery.sbRight, bottom: parsedQuery.sbBottom },
});
dbgr.placeBesideScreen(() => layout.screenBounds());
dbgr.keepOffTouchKeyboard(() => layout.touchKeyboardRoom !== null);
for (const DevicePanel of [SysViaPanel, UserViaPanel, CrtcPanel, SoundChipPanel, VideoUlaPanel])
    if (DevicePanel.fits(processor))
        new DevicePanel({ cpu: processor, arrangement: panelArrangement, audio: audioHandler });
new FdcPanel({
    cpu: processor,
    arrangement: panelArrangement,
    visualiser: discVisualiser,
    storage: benchmarkPage ? null : () => window.localStorage,
});
if (PagingPanel.fits(processor))
    new PagingPanel({ cpu: processor, arrangement: panelArrangement, showBank: (bank) => dbgr.showBank(bank) });
if (BasicPanel.fits(processor)) {
    new BasicPanel({
        cpu: processor,
        arrangement: panelArrangement,
        keys: panelKeys,
        runUntil: (stopsHere) => dbgr.runUntil(stopsHere),
        inDebugger: () => dbgr.inDebugger(),
    });
}
new DebugMenu({ arrangement: panelArrangement, dbgr });

if (!parsedQuery.embed && !model.isAtom) {
    new TouchKeyboard({
        processor,
        model,
        keyboard,
        layout,
        loop,
        beeb,
        forced: !!parsedQuery.touchkeys,
        openMedia: () => mediaWindow.openFor(0),
        onAnyKeyDown,
        gamepadRemaps: gamepad.remapped,
    });
}

panelArrangement.reopen();

// Everything a setting can reach now exists.
settings.on("audioOutput", (output) => audioHandler.setAudioOutput(output));
settings.on("speakerAmount", (amount) => audioHandler.setSpeakerAmount(amount));
settings.on("displayMode", (mode) => {
    display.setMode(mode);
    config.setPersistenceInUse(display.persistenceSetting());
    // The monitor picture follows the new filter, and may have changed shape.
    layout.resize();
});
config.setPersistenceInUse(display.persistenceSetting());
for (const { setting } of persistenceSettings()) {
    display.setPersistence(setting, settings[setting]);
    settings.on(setting, (persistence) => display.setPersistence(setting, persistence));
}
settings.on("keyLayout", (chosen) => keyboard.setKeyLayout(chosen));
settings.on("tubeCpuMultiplier", (multiplier) => {
    if (processor.hasTube) processor.tube.cpuMultiplier = multiplier;
});
const rerouteAnalogue = () => inputs.updateAdcSources(settings.mouseJoystickEnabled, settings.microphoneChannel);
settings.on("mouseJoystickEnabled", rerouteAnalogue);
settings.on("microphoneChannel", (channel) => {
    rerouteAnalogue();
    if (channel !== undefined) inputs.setupMicrophone();
});
config.addEventListener(RestartRequiredEvent.type, async () => {
    const restart = await modals.confirm(
        "Your change is saved, but only takes effect when the emulator restarts. Restart now?",
        "Restart now",
        "Later",
    );
    if (restart) window.location.reload();
});

new PageActions({ loop, processor, beeb, modals, parsedQuery, version });

// ------------------------------------------------------------------------
// Start it up.
// ------------------------------------------------------------------------

// Described while the machine starts, so a switch to the machine the disc needs comes before the boot.
const bootDisc = plan.mayNeedAnotherModel ? media.describe(plan.media.discImage) : null;
const startPromise = beeb.initialise(plan.media);

(async () => {
    try {
        machineSwitch.announce();
        await startPromise;
        if (benchmarkPage) {
            const commit = import.meta.env.JSBEEB_COMMIT;
            await benchmarkPage.run({
                processor,
                display,
                audioHandler,
                beeb,
                loop,
                modals,
                parsedQuery,
                takenFromHost,
                commit,
                version,
            });
        } else {
            const started = await startAsTheUrlAsks(plan, {
                bootDisc,
                machineSwitch,
                drive0: media.slots.drive(0),
                renderer: display.canvas.renderer,
                noteStart: (details) => {
                    noteMachineStart(settings, parsedQuery, details, audioHandler.ready);
                    if (hasVideoNula) noteFeature(VideoNulaFeature, "fitted");
                },
                beeb,
                dbgr,
                snapshots,
                loop,
            });
            if (!started) return;
        }
        // A shared session's way in is the More menu, which the desktop app has removed by now.
        if (isDesktopApp()) return;
        const sessionContext = {
            processor,
            model,
            takenFromHost,
            loop,
            keyboard,
            slots: media.slots,
            version,
            transport: webRtcTransport(createRendezvousClient()),
            codec: gzipCodec,
            page: sessionPage(urlState, panelArrangement),
        };
        new SessionDialog({
            session: startSessionFromUrl(parsedQuery, sessionContext),
            refusal: sessionRefusal(sessionContext),
            host: hostAndRun(loop, (name) => hostSession(sessionContext, name)),
            join: (room, name) => window.location.assign(joinLink(room, name, urlState.params)),
        });
    } catch (error) {
        console.error("Error initialising emulator:", error);
        benchmarkPage?.fail(error);
        noteError("startup", error);
        modals.showError("initialising", error);
    }
})();

// ------------------------------------------------------------------------
// The console surface the wiki documents, and the desktop app's hooks.
// ------------------------------------------------------------------------

exposeConsoleSurface(window, { loop, processor, video, audioHandler, dbgr });

// Hooks for electron.
electron({
    settings,
    media,
    modals,
    loadStateFile: snapshots.loadStateFromFile.bind(snapshots),
    panels: panelArrangement,
    actions: {
        "soft-reset": () => beeb.reset({ hard: false }),
        "hard-reset": () => beeb.reset({ hard: true }),
        "save-state": () => snapshots.saveState(),
        media: () => mediaWindow.open(),
        rewind: () => rewindUI.open(),
        pause: () => loop.stop(true),
        resume: () => loop.go(),
        "toggle-debugger": () => dbgr.toggleDebugger(),
        "toggle-debug-panels": () => dbgr.togglePanels(),
    },
});

// From here on an uncaught error is not a failed start; see src/web/browser-floor.js.
window.jsbeebStartupFinished?.();
