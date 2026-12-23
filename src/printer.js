export const MaxBufferedChars = 64 * 1024;

/** The machine has printed a character. */
export class PrinterOutputEvent extends Event {
    static type = "output";

    /** @param {string} char */
    constructor(char) {
        super(PrinterOutputEvent.type);
        /** @type {string} */
        this.char = char;
    }
}

/** The machine has printed for the first time, just before the PrinterOutputEvent for that character. */
export class FirstOutputEvent extends Event {
    static type = "first-output";

    constructor() {
        super(FirstOutputEvent.type);
    }
}

/**
 * Centronics printer attached to the user VIA: acknowledges each character and keeps the most
 * recent output so it can be shown whenever a printer window is opened.
 */
export class Printer extends EventTarget {
    constructor() {
        super();
        this._cpu = null;
        this._olderText = "";
        this._newerText = "";
        this._hasPrinted = false;
    }

    outputStrobe(level, output) {
        if (!output || level) return;

        const { uservia, replaying } = this._cpu;
        // Ack the character by pulsing CA1 low.
        uservia.setca1(false);
        uservia.setca1(true);
        if (!replaying) this._append(String.fromCharCode(uservia.ora));
    }

    attach(cpu) {
        this._cpu = cpu;
        // The ack line idles high, so that each ack is a falling edge.
        cpu.uservia.setca1(true);
    }

    /** The most recent output, at most MaxBufferedChars of it. */
    get text() {
        return (this._olderText + this._newerText).slice(-MaxBufferedChars);
    }

    /** Forgets the output so far. */
    clear() {
        this._olderText = "";
        this._newerText = "";
    }

    _append(char) {
        // Two chunks so the bound costs a trim when the text is read, not one per character.
        this._newerText += char;
        if (this._newerText.length >= MaxBufferedChars) {
            this._olderText = this._newerText;
            this._newerText = "";
        }
        if (!this._hasPrinted) {
            this._hasPrinted = true;
            this.dispatchEvent(new FirstOutputEvent());
        }
        this.dispatchEvent(new PrinterOutputEvent(char));
    }
}
