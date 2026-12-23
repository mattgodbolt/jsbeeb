import { discFor, savedDisc } from "./fdc.js";
import { KeyLayout } from "./keymap.js";
import { loadData } from "./loader.js";
import { openIfZip } from "./media-resolver.js";

/** A disc whose bytes are embedded in save files, as the page embeds a disc from the user's own computer. */
export function embeddedDisc(name, data, layout) {
    const disc = discFor(name, data, undefined, layout);
    // Copied because a Node Buffer has a toJSON of its own, which would run before snapshotToJSON encodes the bytes.
    disc.setOriginalImage(new Uint8Array(data));
    return disc;
}

/**
 * `session.keyboard`: the same members as a web `Beeb`'s `keyboard`, plus `keyDownRaw`, `keyUpRaw` and `held`, which
 * only a session has.
 */
export class SessionKeyboard {
    constructor(session) {
        this._session = session;
    }

    /** Types `text`, running the machine until the last key is up. Unlike the session's own `type`, adds no RETURN. */
    type(text) {
        return this._session._machine.typeKeys(text);
    }

    keyDown(code, shiftDown = false) {
        this._session.keyDown(code, shiftDown);
    }

    keyUp(code) {
        this._session.keyUp(code);
    }

    /** Holds BREAK down, or with false lets it go. */
    setBreak(down) {
        this._session._machine.processor.setReset(down);
    }

    /** Releases every key, and cancels any typing still pending. */
    releaseAll() {
        this._session.releaseAllKeys();
    }

    /** Whether any typing is still pending. */
    get typing() {
        return this._session.typingPending;
    }

    cancelTyping() {
        this._session.cancelTyping();
    }

    /** The KeyLayout in use. */
    get layout() {
        return this._session._machine.processor.keyLayout;
    }

    /**
     * Also releases any held keys, since they were pressed using the old layout. Throws for the natural layout, which
     * maps the characters that keys type: a session presses keys by `KeyboardEvent.code` instead.
     */
    set layout(layout) {
        if (layout === KeyLayout.natural)
            throw new Error(
                "A session presses keys by code, which the natural layout does not map; use physical or gaming",
            );
        this._session._machine.processor.setKeyLayout(layout);
        this.setBreak(false);
        // A key the typist has down must stay down: it toggles each key, so would press a cleared one again.
        if (!this.typing) this._session._keyboard.clearKeys();
    }

    keyDownRaw(colRow) {
        this._session.keyDownRaw(colRow);
    }

    keyUpRaw(colRow) {
        this._session.keyUpRaw(colRow);
    }

    held() {
        return this._session.heldKeys();
    }
}

/** A copy of an ArrayBuffer or Uint8Array, as the caller may go on to reuse theirs. */
const copyOf = (bytes) => new Uint8Array(bytes).slice();

/**
 * `session.media`: the same members as a web `Beeb`'s `media`. A disc or tape source is either a reference, as the
 * session's `loadDiscImage` takes, or `{ name, bytes }`. If it is a zip, the image inside it is used.
 */
export class SessionMedia {
    constructor(session) {
        this._session = session;
    }

    /**
     * Puts a disc in `drive`. A disc loaded from bytes is embedded in save files, as one read from a path is.
     * @returns {Promise<{name: string, ref: string|null, ignored: string[]}>} `ref` is null for bytes
     */
    async loadDisc(source, { drive = 0 } = {}) {
        this._session._requireDrive(drive);
        if (typeof source === "string") return { ...(await this._session.loadDiscImage(source, drive)), ref: source };
        const { name, data, ignored } = await openIfZip(source.name, copyOf(source.bytes));
        this._session._putDisc(drive, embeddedDisc(name, data), undefined);
        return { name, ref: null, ignored };
    }

    /**
     * Puts a tape in the recorder and presses PLAY.
     * @returns {Promise<{name: string, ref: string|null, ignored: string[]}>} `ref` is null for bytes
     */
    async loadTape(source) {
        const { name, data, ignored } =
            typeof source === "string"
                ? await this._session._resolveMedia("tape", source)
                : await openIfZip(source.name, copyOf(source.bytes));
        await this._session.loadTape(name, data);
        return { name, ref: typeof source === "string" ? source : null, ignored };
    }

    /**
     * The disc in `drive` with what the machine has written, as an SSD or DSD for `loadDisc`, or null if it is empty.
     * Throws if a sector will not fit one, which includes a sector the machine is part way through writing; between
     * sectors, a file may be only partly there.
     * @returns {{name: string, bytes: Uint8Array} | null}
     */
    saveDisc(drive = 0) {
        this._session._requireDrive(drive);
        const { disc } = this._session.processor.fdc.drives[drive];
        return disc ? savedDisc(disc) : null;
    }

    ejectDisc(drive = 0) {
        this._session._putDisc(drive, undefined, undefined);
    }

    ejectTape() {
        const { tapeInterface, inputLog } = this._session._machine.processor;
        tapeInterface.setTape(undefined);
        inputLog?.refuse("a tape change");
    }

    /**
     * Writes a BASIC program into memory at once, so the machine must have booted, and with `run` types RUN.
     * @param {string | {ref: string} | {text: string}} source - the program's text, or a reference to it, which a
     *   string always is: an `http:`, `https:` or `file:` URL, or a path, looked for in the repository's `public/`
     *   folder and then in its root
     * @param {{run?: boolean}} [options]
     */
    async loadBasic(source, { run = false } = {}) {
        const ref = typeof source === "string" ? source : source.ref;
        const text = ref === undefined ? source.text : String.fromCharCode(...(await loadData(ref)));
        await this._session.loadBasic(text);
        if (run) await this._session.type("RUN");
    }
}

/** `session.sound`: the sound chip, which an Atom does not have. */
export class SessionSound {
    constructor(chip) {
        this._chip = chip;
        this._capture = null;
    }

    /** The chip's registers, `{ tone, noise, volume, lfsr, latchedRegister }`, or null on an Atom. */
    state() {
        return this._chip?.getState() ?? null;
    }

    /**
     * Starts noting each byte written to the chip, until `stop()` on what it returns, which gives them as
     * `{ cycle, value }`. There is one at a time: starting another ends the last, whose `stop()` then gives nothing.
     */
    capture() {
        if (!this._chip) throw new Error("An Atom has no sound chip to capture");
        const capture = { stop: () => (this._capture === capture ? this._chip.stopCapture() : []) };
        this._capture = capture;
        this._chip.startCapture();
        return capture;
    }
}
