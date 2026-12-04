import { resetFromHost } from "../replay.js";
import { TickEvent } from "./emulation-loop.js";
import { fittedLights, litLights, LightsEvent } from "./lights.js";

/** The machine was reset: `hard` for power on, after which it has no past to go back to. */
export class ResetEvent extends Event {
    static type = "machine-reset";

    constructor(hard) {
        super(ResetEvent.type);
        this.hard = hard;
    }
}

const sameLights = (a, b) => a.size === b.size && [...a].every((light) => b.has(light));

/**
 * What is done to the running machine as a whole, by the page or an embedder, with its events. `lights` is the Set
 * of lights on, of those in `fittedLights`, and a LightsEvent says when it changes.
 */
export class MachineOperations extends EventTarget {
    constructor({ processor, model, loop }) {
        super();
        this.processor = processor;
        this.fittedLights = fittedLights(model, processor);
        this.lights = new Set();
        loop.addEventListener(TickEvent.type, () => this._followLights());
    }

    /** BREAK, or power off and on again when `hard`. */
    reset(hard) {
        resetFromHost(this.processor, hard);
        this.dispatchEvent(new ResetEvent(hard));
    }

    _followLights() {
        const lit = litLights(this.processor, this.fittedLights);
        if (sameLights(lit, this.lights)) return;
        this.lights = lit;
        this.dispatchEvent(new LightsEvent(lit));
    }
}
