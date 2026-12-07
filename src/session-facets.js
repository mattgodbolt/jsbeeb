import { discFor } from "./fdc.js";
import { KeyLayout } from "./keymap.js";
import { loadData } from "./loader.js";
import { openIfZip } from "./media-resolver.js";

/**
 * A disc a save file carries whole, as the page carries one from the user's own computer: its bytes are copied out
 * of any Buffer, whose own toJSON would win over snapshotToJSON's encoding.
 */
export function carriedDisc(name, data, layout) {
    const disc = discFor(name, data, undefined, layout);
    disc.setOriginalImage(new Uint8Array(data));
    return disc;
}

/**
 * `session.keyboard`: the members a web `Beeb`'s keyboard has, over the session's own methods, plus the matrix keys
 * only a session offers.
 */
export class SessionKeyboard {
    constructor(session) {
        this._session = session;
    }

    /** As the session's `type`: types `text` and a RETURN, running the machine until the last key is up. */
    type(text) {
        return this._session.type(text);
    }

    /** As the session's `keyDown`. */
    keyDown(code, shiftDown = false) {
        this._session.keyDown(code, shiftDown);
    }

    /** As the session's `keyUp`. */
    keyUp(code) {
        this._session.keyUp(code);
    }

    /** As the session's `releaseAllKeys`, dropping any typing still pending. */
    releaseAll() {
        this._session.releaseAllKeys();
    }

    /** As the session's `typingPending`. */
    get typing() {
        return this._session.typingPending;
    }

    cancelTyping() {
        this._session.cancelTyping();
    }

    /** The KeyLayout host keys are mapped through. */
    get layout() {
        return this._session._machine.processor.keyLayout;
    }

    /**
     * Releases the keys held, which were pressed through the layout before. The natural layout is refused: it maps
     * the character a host key types, and a session presses keys by `KeyboardEvent.code`.
     */
    set layout(layout) {
        if (layout === KeyLayout.natural)
            throw new Error(
                "A session presses keys by code, which the natural layout does not map; use physical or gaming",
            );
        this._session._machine.processor.setKeyLayout(layout);
        this._session._keyboard.clearKeys();
    }

    /** As the session's `keyDownRaw`. */
    keyDownRaw(colRow) {
        this._session.keyDownRaw(colRow);
    }

    /** As the session's `keyUpRaw`. */
    keyUpRaw(colRow) {
        this._session.keyUpRaw(colRow);
    }

    /** As the session's `heldKeys`. */
    held() {
        return this._session.heldKeys();
    }
}

/**
 * `session.media`: the members a web `Beeb`'s media has. A source is a reference, as the session's `loadDiscImage`
 * takes one, or `{ name, bytes }`, a zip opened for the image in it.
 */
export class SessionMedia {
    constructor(session) {
        this._session = session;
    }

    /**
     * Puts a disc in `drive`, by reference as `loadDiscImage` does, or from bytes, which a save file then carries as
     * it carries a disc read from a path.
     * @returns {Promise<{name: string, ref: string|null, ignored: string[]}>} `ref` is null for bytes
     */
    async loadDisc(source, { drive = 0 } = {}) {
        if (typeof source === "string") return { ...(await this._session.loadDiscImage(source, drive)), ref: source };
        const { name, data, ignored } = await openIfZip(source.name, source.bytes);
        this._session._putDisc(drive, carriedDisc(name, data), undefined);
        return { name, ref: null, ignored };
    }

    /**
     * Puts a tape in the recorder and presses PLAY, as the session's `loadTape` does.
     * @returns {Promise<{name: string, ref: string|null, ignored: string[]}>} `ref` is null for bytes
     */
    async loadTape(source) {
        const { name, data, ignored } =
            typeof source === "string"
                ? await this._session._resolveMedia("tape", source)
                : await openIfZip(source.name, source.bytes);
        await this._session.loadTape(name, data);
        return { name, ref: typeof source === "string" ? source : null, ignored };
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
     * Puts a BASIC program in memory, as the session's `loadBasic` does, and with `run` types RUN. A reference is
     * what the page's `loadBasic=` takes: an `https:` or `file:` URL, or a path in the built-in folder.
     */
    async loadBasic(source, { run = true } = {}) {
        const bytes = typeof source === "string" ? await loadData(source) : source.bytes;
        await this._session.loadBasic(String.fromCharCode(...bytes));
        if (run) await this._session.type("RUN");
    }
}
