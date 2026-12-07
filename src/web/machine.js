import { cmosFor, machineSpec } from "../machine-spec.js";
import { Econet } from "../econet.js";
import { coProcessorModelFor } from "../models.js";
import { NoticeEvent } from "../notice.js";

/** The `fittings` asked for that `model` can take, as the CPU wants them handed over. */
export function fittingsFor(model, { tube, music5000, teletextAdaptor, midi }) {
    const tubeModel = coProcessorModelFor(model, tube ?? false);
    return {
        tube: model.takesCoProcessor ? tubeModel : null,
        hasMusic5000: music5000 && model.has1MHzBus,
        hasTeletextAdaptor: teletextAdaptor && model.has1MHzBus,
        hasMidiInterface: !!midi && model.has1MHzBus,
    };
}

/**
 * The machine's fittings as the CPU wants them handed over. Pure, so the bank
 * and flag decisions are testable on their own.
 */
const browserGamepads = () =>
    // Gamepads are only available in secure contexts. If e.g. loading from http:// urls they aren't there.
    navigator.getGamepads ? navigator.getGamepads() : [];

export function buildEmulationConfig({
    model,
    fittings,
    keyLayout,
    keymap,
    gamepads = browserGamepads,
    cpuMultiplier,
    tubeCpuMultiplier,
    videoCyclesBatch,
    userPort,
    printer,
}) {
    const { midi } = fittings;
    return machineSpec({
        keyLayout,
        keymap,
        cpuMultiplier,
        tubeCpuMultiplier,
        videoCyclesBatch,
        ...fittingsFor(model, fittings),
        hasAmxMouse: fittings.amxMouse,
        vdfsStore: fittings.vdfs,
        midiAddress: midi?.address,
        midiInterrupt: midi?.interrupt,
        midiOutput: midi?.output,
        bankRoms: fittings.bankRoms,
        extraRoms: fittings.extraRoms,
        userPort,
        printerPort: printer,
        getGamepads: gamepads,
    });
}

/**
 * The emulated machine itself: the processor with everything bolted to it. The CMOS is kept by `cmos.store`, or in
 * memory when it is null, and starts with `cmos.initial`; what the machine has to say goes to `onNotice`.
 */
export class Machine {
    constructor({
        model,
        fittings,
        keyLayout,
        keymap,
        gamepads,
        cpuMultiplier,
        tubeCpuMultiplier,
        videoCyclesBatch,
        userPort,
        printer,
        speechOutput,
        video,
        audioHandler,
        gamepad,
        cmos,
        onNotice,
        build = (cpuModel, options) => new cpuModel.Cpu(cpuModel, options),
    }) {
        this.speechOutput = speechOutput;
        const { econet } = fittings;
        this.econet = econet ? new Econet(econet.stationId, model.cyclesPerSecond) : null;
        this.cmos = cmosFor(model, cmos.store, this.econet, cmos.initial);
        this.spec = buildEmulationConfig({
            model,
            fittings,
            keyLayout,
            keymap,
            gamepads,
            cpuMultiplier,
            tubeCpuMultiplier,
            videoCyclesBatch,
            userPort,
            printer,
        });

        this.processor = build(model, {
            video,
            soundChip: audioHandler.soundChip,
            ddNoise: audioHandler.ddNoise,
            relayNoise: audioHandler.relayNoise,
            music5000: this.spec.hasMusic5000 ? audioHandler.music5000 : null,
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
