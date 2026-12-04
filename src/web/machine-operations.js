import { resetFromHost } from "../replay.js";

/** The machine was reset: `hard` for power on, after which it has no past to go back to. */
export class ResetEvent extends Event {
    static type = "machine-reset";

    constructor(hard) {
        super(ResetEvent.type);
        this.hard = hard;
    }
}

/** What is done to the running machine as a whole, by the page or an embedder, with its events. */
export class MachineOperations extends EventTarget {
    constructor({ processor }) {
        super();
        this.processor = processor;
    }

    /**
     * BREAK, or power off and on again when `hard`. Whoever keeps the machine's history forgets it on a hard
     * reset's ResetEvent.
     */
    reset(hard) {
        resetFromHost(this.processor, hard, () => {});
        this.dispatchEvent(new ResetEvent(hard));
    }
}
