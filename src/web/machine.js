import { machineSpec } from "../machine-spec.js";
import { Cmos } from "../cmos.js";
import { Econet } from "../econet.js";
import { tubeModelFor } from "../models.js";
import { NoticeEvent } from "../notice.js";

/**
 * The machine's fittings as the CPU wants them handed over. Pure, so the bank
 * and flag decisions are testable on their own.
 */
export function buildEmulationConfig({
    model,
    fittings,
    keyLayout,
    cpuMultiplier,
    tubeCpuMultiplier,
    videoCyclesBatch,
    userPort,
    printer,
}) {
    const { midi } = fittings;
    return machineSpec({
        keyLayout,
        cpuMultiplier,
        tubeCpuMultiplier,
        videoCyclesBatch,
        tube: fittings.tube ? tubeModelFor(model) : null,
        hasMusic5000: fittings.music5000,
        hasTeletextAdaptor: fittings.teletextAdaptor,
        hasAmxMouse: fittings.amxMouse,
        vdfsStore: fittings.vdfs,
        hasMidiInterface: !!midi && !model.isAtom,
        midiAddress: midi?.address,
        midiInterrupt: midi?.interrupt,
        midiOutput: midi?.output,
        bankRoms: fittings.bankRoms,
        extraRoms: fittings.extraRoms,
        userPort,
        printerPort: printer,
        getGamepads: function () {
            // Gamepads are only available in secure contexts. If e.g. loading from http:// urls they aren't there.
            return navigator.getGamepads ? navigator.getGamepads() : [];
        },
    });
}

/**
 * The emulated machine itself: the processor with everything bolted to it. The CMOS is kept by `cmos`, or in memory
 * when it is null, and what the machine has to say goes to `onNotice`.
 */
export class Machine {
    constructor({
        model,
        fittings,
        keyLayout,
        cpuMultiplier,
        tubeCpuMultiplier,
        videoCyclesBatch,
        userPort,
        printer,
        speechOutput,
        video,
        audioHandler,
        gamepad,
        cmos = null,
        onNotice,
        build = (cpuModel, options) => new cpuModel.Cpu(cpuModel, options),
    }) {
        this.speechOutput = speechOutput;
        const { econet } = fittings;
        this.econet = econet ? new Econet(econet.stationId, model.cyclesPerSecond) : null;
        this.cmos = new Cmos(cmos, model.cmosOverride, this.econet);
        this.spec = buildEmulationConfig({
            model,
            fittings,
            keyLayout,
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
            music5000: fittings.music5000 ? audioHandler.music5000 : null,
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
