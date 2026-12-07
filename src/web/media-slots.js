import { sourceName } from "./media-catalogue.js";

const DriveNames = ["drive 0", "drive 1"];

/** How a load into a slot ended. */
export const LoadResult = Object.freeze({
    loaded: "loaded",
    overtaken: "overtaken",
    failed: "failed",
    nothing: "nothing",
});

/** Media has gone into a slot or come out of it. */
export class SlotInstalledEvent extends Event {
    static type = "installed";

    /**
     * @param {Slot} slot
     * @param {boolean} recent whether what went in counts as loaded recently
     */
    constructor(slot, recent) {
        super(SlotInstalledEvent.type);
        /** @type {Slot} */
        this.slot = slot;
        /** @type {boolean} */
        this.recent = recent;
    }
}

/** Something about a slot has moved: what it holds, how it is known, the load in flight or the last failure. */
export class SlotChangedEvent extends Event {
    static type = "changed";

    /** @param {Slot} slot */
    constructor(slot) {
        super(SlotChangedEvent.type);
        /** @type {Slot} */
        this.slot = slot;
    }
}

/** A load or put has ended. */
export class MediaLoadEvent extends Event {
    static type = "media-load";

    /**
     * @param {object} load
     * @param {Slot} load.slot
     * @param {string | undefined} load.entry
     * @param {string | undefined} load.ref
     * @param {string} [load.source]
     * @param {string} load.result
     * @param {unknown} [load.error]
     */
    constructor({ slot, entry, ref, source, result, error }) {
        super(MediaLoadEvent.type);
        /** @type {Slot} */
        this.slot = slot;
        /** @type {string | undefined} how it was asked for, as MediaSlots.load's and put's `entry` */
        this.entry = entry;
        /** @type {string | undefined} the reference it ended up with */
        this.ref = ref;
        /** @type {string | undefined} the descriptor's source, for a load */
        this.source = source;
        /** @type {string} a LoadResult */
        this.result = result;
        /** @type {unknown} why it failed */
        this.error = error;
    }
}

/** One place media goes: a drive or the deck. What it holds is read from the machine itself. */
class Slot {
    constructor(slots, kind, index) {
        this.slots = slots;
        this.kind = kind;
        this.index = index;
        this.name = kind === "tape" ? "the deck" : DriveNames[index];
        this.id = kind === "tape" ? "deck" : `drive${index}`;
        /** How the media is known: a URL reference, or a session: reference for a file opened here. */
        this.ref = undefined;
        this.inUrl = false;
        /** The descriptor of the load in flight, and of the load that last failed, for the window. */
        this.busy = null;
        this.failed = null;
        this.claim = null;
    }

    get isDeck() {
        return this.kind === "tape";
    }

    get media() {
        const { processor } = this.slots;
        return this.isDeck ? processor.tapeInterface.tape : processor.fdc.drives[this.index].disc;
    }

    /** The URL parameters that name this slot's media, cleared when it is unnamed or empty. */
    urlParams() {
        return this.urlParamsFor(this.inUrl ? this.ref : undefined);
    }

    /** The URL parameters that would name `ref` as this slot's media. */
    urlParamsFor(ref) {
        if (this.isDeck) return { tape: ref };
        // The URL has always called the drives disc1 and disc2, and a bare disc means disc1.
        return this.index === 0 ? { disc: undefined, disc1: ref } : { disc2: ref };
    }

    /** What the URL names for this slot now, reading a bare disc as disc1. */
    namedInUrl(params) {
        if (this.isDeck) return params.tape;
        return this.index === 0 ? (params.disc1 ?? params.disc) : params.disc2;
    }
}

/**
 * The three slots media goes in: drive 0, drive 1 and the cassette deck. Each slot is the one
 * owner of what it holds, how it is known, the load in flight and the last failure, so every
 * route that changes one (the list, a dropped file, the URL at startup, the desktop menu, a
 * restored state) comes through here and the rest of the page only listens. A load asked for
 * later always wins over one still in flight, whichever finishes first.
 */
/** `promise`, or a rejection with `signal`'s reason as soon as it aborts. */
export function unlessAborted(promise, signal) {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const onAbort = () => reject(signal.reason);
        signal.addEventListener("abort", onAbort, { once: true });
        const settle = (then) => (value) => {
            signal.removeEventListener("abort", onAbort);
            then(value);
        };
        promise.then(settle(resolve), settle(reject));
    });
}

export class MediaSlots extends EventTarget {
    /**
     * @param {object} deps
     * @param {object} deps.loader fetches a reference into a disc or a tape (loadDiscImage, loadTapeImage)
     * @param {import("./drives.js").Drives} deps.drives
     * @param {(description: string, error: unknown) => void} deps.onLoadFailure told of each load that fails
     */
    constructor({ loader, drives, processor, onLoadFailure }) {
        super();
        this.onLoadFailure = onLoadFailure;
        this.loader = loader;
        this.drives = drives;
        this.processor = processor;
        this.driveSlots = [0, 1].map((index) => new Slot(this, "disc", index));
        this.deck = new Slot(this, "tape", 0);
        this.disposed = false;
    }

    /** Loads in flight, and any asked for after, put nothing in the machine. */
    dispose() {
        this.disposed = true;
        for (const slot of this.all) slot.claim?.abort();
    }

    /** Makes `slot` the next load's, or media put straight in's, overtaking a load in flight however long it takes. */
    _claim(slot) {
        slot.claim?.abort();
        return (slot.claim = new AbortController());
    }

    get all() {
        return [...this.driveSlots, this.deck];
    }

    drive(index) {
        return this.driveSlots[index];
    }

    /** What a slot holds, by the reference it is known by. */
    holding(ref) {
        return this.all.find((slot) => slot.media && slot.ref === ref) ?? null;
    }

    /**
     * Loads a descriptor's media into a slot, reporting a failure on the slot and to `onLoadFailure`.
     * The default fetch resolves the descriptor's reference; `fetch` can make the media some
     * other way (a disc created on Google Drive, say) and name the reference it ends up with.
     *
     * @param {object} [options]
     * @param {Function} [options.fetch] async, returning `{ media, ref }`; a failure of it is not kept for a retry
     * @param {boolean} [options.inUrl] whether the URL names what was loaded; a file opened this session never is
     * @param {boolean} [options.recent] whether it counts as loaded recently; what a page starts with does not
     * @param {string} [options.entry] how the load was asked for: `list`, `recent`, `retry`, `create`, `url`,
     *   `default` or `menu`, or `api` from `Beeb`'s media facet, which reports through `attempt`
     * @returns {Promise<string>} a LoadResult
     */
    async load(slot, descriptor, { entry, ...options } = {}) {
        const { result, ref = descriptor.ref, error } = await this.attempt(slot, descriptor, options);
        this.reportLoad({ slot, entry, ref, source: descriptor.source, result, error });
        return result;
    }

    /**
     * Loads as `load` does, but leaves the report to the caller.
     * @param {object} [options] as `load`'s, and `awaited`, whether whoever asked hears a failure, so that
     *   `onLoadFailure` need not; the caller reports the load, `Beeb`'s media facet with the entry `api`
     * @returns {Promise<{ result: string, ref?: string, error?: unknown }>}
     */
    async attempt(slot, descriptor, { fetch, inUrl, recent = true, awaited = false } = {}) {
        if (this.disposed) return { result: LoadResult.overtaken };
        const claim = this._claim(slot);
        const overtaken = () => slot.claim !== claim || this.disposed;
        slot.busy = descriptor;
        slot.failed = null;
        this.changed(slot);
        try {
            const fetching = (fetch ?? (() => this.fetchDefault(slot, descriptor)))();
            const { media, ref = descriptor.ref } = await unlessAborted(fetching, claim.signal);
            if (overtaken()) return { result: LoadResult.overtaken, ref };
            if (!media) {
                slot.busy = null;
                this.changed(slot);
                return { result: LoadResult.nothing, ref };
            }
            this.install(slot, media, ref, inUrl ?? descriptor.source !== "session", recent);
            return { result: LoadResult.loaded, ref };
        } catch (error) {
            if (overtaken()) return { result: LoadResult.overtaken };
            slot.busy = null;
            if (!fetch) slot.failed = { descriptor, error };
            if (!awaited) this.onLoadFailure(`${descriptor.title} from ${sourceName(descriptor.source)}`, error);
            this.changed(slot);
            return { result: LoadResult.failed, error };
        }
    }

    async fetchDefault(slot, descriptor) {
        const media = slot.isDeck
            ? await this.loader.loadTapeImage(descriptor.ref)
            : await this.loader.loadDiscImage(descriptor.ref, this.drives.layoutForDrive(slot.index));
        return { media };
    }

    /**
     * Media that is already to hand goes straight in, overtaking any load still in flight.
     *
     * @param {object} [options]
     * @param {boolean} [options.recent] whether it counts as loaded recently; a restored state's media does not
     * @param {string} [options.entry] how it was asked for: `drop`, `file` or `restore`
     */
    put(slot, media, ref, { inUrl = true, recent = true, entry } = {}) {
        if (this.disposed) return;
        this._claim(slot);
        this.install(slot, media, ref, inUrl, recent);
        this.reportLoad({ slot, entry, ref, result: LoadResult.loaded });
    }

    /**
     * Changes the disc in a drive where it is, which no more replays than putting another disc in would, and
     * overtakes a load in flight as `put` does, so that the change is not lost under the disc that load brings.
     */
    rewrite(slot, change) {
        this._claim(slot);
        slot.busy = null;
        this.processor.inputLog?.refuse(`a disc change in drive ${slot.index}`);
        change();
        this.changed(slot);
    }

    eject(slot) {
        this._claim(slot);
        this.install(slot, undefined, undefined, true);
    }

    install(slot, media, ref, inUrl, recent = true) {
        slot.busy = null;
        slot.failed = null;
        this.processor.inputLog?.refuse(slot.isDeck ? "a tape change" : `a disc change in drive ${slot.index}`);
        if (slot.isDeck) this.processor.tapeInterface.setTape(media);
        else if (media) this.drives.putDiscIn(slot.index, media);
        else this.drives.eject(slot.index);
        slot.ref = media ? ref : undefined;
        slot.inUrl = inUrl;
        this.dispatchEvent(new SlotInstalledEvent(slot, recent && !!slot.ref));
        this.changed(slot);
    }

    /** A restored state has put the machine's side of every slot back, behind the slots' backs. */
    restored() {
        for (const slot of this.driveSlots) this.drives.followRestoredPitch(slot.index);
        for (const slot of this.all) this.changed(slot);
    }

    reportLoad(load) {
        if (this.disposed) return;
        this.dispatchEvent(new MediaLoadEvent(load));
    }

    changed(slot) {
        if (this.disposed) return;
        this.dispatchEvent(new SlotChangedEvent(slot));
    }
}
