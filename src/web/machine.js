import { machineSpec, NoDebugger } from "../machine-spec.js";
import { Cmos, localStoragePersistence } from "../cmos.js";
import { Econet } from "../econet.js";
import { tubeModelFor } from "../models.js";
import { errorText, NoticeEvent } from "../notice.js";

/**
 * The machine's fittings as the CPU wants them handed over. Pure, so the bank
 * and flag decisions are testable on their own.
 */
export function buildEmulationConfig({
    model,
    settings,
    parsedQuery,
    keyLayout,
    cpuMultiplier,
    extraRoms,
    bankRoms,
    userPort,
    printer,
    vdfsStore,
    midiOutput,
}) {
    return machineSpec({
        keyLayout,
        cpuMultiplier,
        tubeCpuMultiplier: settings.tubeCpuMultiplier,
        videoCyclesBatch: parsedQuery.videoCyclesBatch,
        tube: settings.coProcessor ? tubeModelFor(model) : null,
        hasMusic5000: settings.hasMusic5000,
        hasTeletextAdaptor: settings.hasTeletextAdaptor,
        hasAmxMouse: settings.hasAmxMouse,
        vdfsStore,
        hasMidiInterface: settings.hasMidiInterface && !model.isAtom,
        midiAddress: settings.midiAddress,
        midiInterrupt: settings.midiInterrupt,
        midiOutput,
        bankRoms,
        extraRoms,
        userPort,
        printerPort: printer,
        getGamepads: function () {
            // Gamepads are only available in secure contexts. If e.g. loading from http:// urls they aren't there.
            return navigator.getGamepads ? navigator.getGamepads() : [];
        },
    });
}

/**
 * The emulated machine itself: the processor with everything bolted to it. The CMOS is kept in the storage
 * `cmosStorage()` gives, and what it has to say goes to `onNotice`.
 */
export class Machine {
    constructor({
        model,
        settings,
        parsedQuery,
        keyLayout,
        cpuMultiplier,
        extraRoms,
        bankRoms,
        stationId,
        userPort,
        printer,
        vdfsStore = null,
        speechOutput,
        midiOutput,
        video,
        audioHandler,
        gamepad,
        cmosStorage,
        onNotice,
        build = (cpuModel, options) => new cpuModel.Cpu(cpuModel, options),
    }) {
        this.speechOutput = speechOutput;
        this.econet = settings.hasEconet ? new Econet(stationId, model.cyclesPerSecond) : null;

        this.cmos = new Cmos(
            localStoragePersistence(cmosStorage, (error) =>
                onNotice({
                    message: `Settings changed with *CONFIGURE will not be kept (${errorText(error)}). Check that this site is allowed to store data, and that its storage is not full.`,
                    title: "Settings",
                    quietKey: "quietCmosSave",
                }),
            ),
            model.cmosOverride,
            this.econet,
        );

        this.spec = buildEmulationConfig({
            model,
            settings,
            parsedQuery,
            keyLayout,
            cpuMultiplier,
            extraRoms,
            bankRoms,
            userPort,
            printer,
            vdfsStore,
            midiOutput,
        });

        this.processor = build(model, {
            dbgr: NoDebugger,
            video,
            soundChip: audioHandler.soundChip,
            ddNoise: audioHandler.ddNoise,
            relayNoise: audioHandler.relayNoise,
            music5000: settings.hasMusic5000 ? audioHandler.music5000 : null,
            cmos: this.cmos,
            econet: this.econet,
            config: this.spec,
        });

        printer.attach(this.processor);
        // The same pad presses the Atom's keys too.
        if (model.isAtom) this.processor.atommc.attachGamepad(gamepad);
        this.processor.teletextAdaptor?.addEventListener(NoticeEvent.type, onNotice);
        this.processor.acia.addEventListener(NoticeEvent.type, onNotice);
    }

    /**
     * Attach an RS-423 composite handler to the ACIA that combines the touchscreen
     * (which sends position data to the BBC) with the speech output (which speaks
     * text the BBC sends out).
     */
    setupRs423Handler() {
        const { processor, speechOutput } = this;
        processor.acia.setRs423Handler({
            onTransmit(val) {
                processor.touchScreen.onTransmit(val);
                if (!processor.replaying) speechOutput.onTransmit(val);
            },
            tryReceive(rts) {
                return processor.touchScreen.tryReceive(rts);
            },
        });
    }
}
