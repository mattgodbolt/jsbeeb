import * as disc from "../fdc.js";
import { DiscLayout } from "../disc.js";
import { loadTapeFromData } from "../tapes.js";
import { errorText } from "../notice.js";
import { MediaResolver, Schemas, openIfZip, routeOf, splitImage } from "../media-resolver.js";
import { MediaSlots } from "./media-slots.js";
import { failingFor, LoadFailures } from "../loader.js";
import { describeBuiltIn, describeSessionFile } from "./media-catalogue.js";

const isTapeName = (name) => /\.uef$/i.test(name);
const sameBytes = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** The example discs that ship with jsbeeb. */
export const BuiltInImages = [
    {
        name: "Elite",
        desc: "An 8-bit classic. Hit F10 to launch from the space station, then use <, >, S, X and A to fly around.",
        file: "elite.ssd",
    },
    {
        name: "Welcome",
        desc: "The disc supplied with BBC Disc systems to demonstrate some of the features of the system.",
        file: "Welcome.ssd",
    },
    {
        name: "Music 5000",
        desc: "The Music 5000 system disk and demo songs.",
        file: "5000mstr36008.ssd",
    },
];

/** A file from this computer has been kept for the session. */
export class FilesChangedEvent extends Event {
    static type = "files-changed";

    constructor() {
        super(FilesChangedEvent.type);
    }
}

/**
 * Getting discs and tapes into the machine: resolving any image reference the
 * URL schema can name, files from this computer, and what every source has to
 * offer. What goes in a drive or the deck funnels through its `slots`.
 */
export class MediaLoader extends EventTarget {
    /**
     * @param {object} deps
     * @param {Function} deps.isSnapshotFile says whether a dropped file is a save state
     * @param {Function} deps.loadSnapshot restores a dropped save state
     * @param {import("./media-catalogue.js").RecentMedia} deps.recent keeps what was loaded recently
     * @param {(notice: { message: string, title: string }) => void} deps.onNotice
     * @param {(description: string, error: unknown) => void} deps.onLoadFailure told of each load into a slot that
     *   fails
     */
    constructor({ processor, model, drives, isSnapshotFile, loadSnapshot, recent, onNotice, onLoadFailure }) {
        super();
        this.processor = processor;
        this.model = model;
        this.drives = drives;
        this.resolver = new MediaResolver();
        this.driveSource = null;
        this.browserSource = null;
        this.isSnapshotFile = isSnapshotFile;
        this.loadSnapshot = loadSnapshot;
        this.onNotice = onNotice;
        this.slots = new MediaSlots({ loader: this, drives, processor, recent, onLoadFailure });
        this.listers = new Map();
        this.describers = new Map();
        /** Files opened this session, by key: the only media the URL cannot name. */
        this.sessionFiles = new Map();
        this.nextSessionFileId = 1;
        this.resolver.addSource("session", (key) => {
            const file = this.sessionFiles.get(key);
            if (!file) throw new Error(`${key} was not opened this session`);
            return { name: file.name, data: file.data, ignored: [] };
        });
        this.addLister("builtin", () => BuiltInImages.map(describeBuiltIn));
        this.addLister("session", () => {
            const files = [...this.sessionFiles];
            const alike = (file) => files.filter(([, other]) => other.name === file.name && other.kind === file.kind);
            return files.map(([key, file]) => {
                const sameName = alike(file);
                const order = sameName.findIndex(([otherKey]) => otherKey === key) + 1;
                return describeSessionFile(key, file.name, file.kind, { order, count: sameName.length });
            });
        });
    }

    /**
     * Register the fetcher behind an image schema; each source calls this as it is constructed. The `drive` and
     * `browser` fetchers make the disc themselves, taking the layout to make it with.
     */
    addSource(schema, fetcher) {
        if (schema === "drive") this.driveSource = fetcher;
        else if (schema === "browser") this.browserSource = fetcher;
        else this.resolver.addSource(schema, fetcher);
    }

    /**
     * Register what a source has to offer the media window: a function returning
     * descriptors (see media-catalogue.js), fetched when the window asks.
     */
    addLister(source, lister) {
        this.listers.set(source, lister);
    }

    /** How a source describes one entry by path; only a source whose descriptors carry a requirement needs one. */
    addDescriber(source, describer) {
        this.describers.set(source, describer);
    }

    /**
     * The descriptor a reference's own source gives for it, whichever way the reference spells
     * the schema, or null: for a source with no describer, a reference it does not know, or a
     * source that cannot answer.
     */
    async describe(ref) {
        const { schema, image } = splitImage(ref);
        const describer = this.describers.get(Schemas[schema]?.source);
        if (!describer) return null;
        try {
            return (await describer(image)) ?? null;
        } catch (error) {
            console.error(`Describing ${ref} failed:`, error);
            return null;
        }
    }

    /**
     * Everything every source offers, merged. A source that fails is reported
     * and left out rather than taking the rest of the list with it.
     *
     * @returns {Promise<{descriptors: object[], failures: string[]}>}
     */
    async listAll() {
        const descriptors = [];
        const failures = [];
        const sources = [...this.listers.keys()];
        const outcomes = await Promise.allSettled(sources.map(async (source) => this.listers.get(source)()));
        outcomes.forEach((outcome, i) => {
            if (outcome.status === "fulfilled") {
                descriptors.push(...outcome.value);
            } else {
                console.error(`Listing ${sources[i]} failed:`, outcome.reason);
                failures.push(`${sources[i]}: ${errorText(outcome.reason)}`);
            }
        });
        return { descriptors, failures };
    }

    /**
     * A file from this computer, into whatever it is for: a save state is
     * restored, a tape goes in the deck, anything else into the named drive.
     *
     * @returns {Promise<?{kind: string, name: string, ref?: string, driveIndex?: number, words: string}>}
     *   what happened, with words for a toast; null when a restore failed and has been reported already
     */
    async openFile(file, driveIndex = 0, entry) {
        const arrayBuffer = await file.arrayBuffer();
        if (this.isSnapshotFile(file.name, arrayBuffer)) {
            if (!(await this.loadSnapshot(file, arrayBuffer))) return null;
            return { kind: "snapshot", name: file.name, words: `Restored the state saved in ${file.name}.` };
        }
        // What a zip holds decides whether it is a tape or a disc, so it is opened first.
        const { name, data, ignored } = await openIfZip(file.name, new Uint8Array(arrayBuffer));
        this.noteIgnoredFiles(name, ignored);
        if (isTapeName(name)) {
            const ref = await this.loadTapeFile(name, data, entry);
            return { kind: "tape", name, ref, words: `Loaded ${name} as the tape.` };
        }
        const ref = this.loadDiscFile(name, data, driveIndex, entry);
        return { kind: "disc", name, ref, driveIndex, words: `Loaded ${name} into drive ${driveIndex}.` };
    }

    /**
     * Keeps a file opened this session for the list, and says so with a FilesChangedEvent.
     * A file with the same name and bytes as one already kept is that one again.
     *
     * @returns {string} the `session:` reference the file is known by
     */
    rememberFile(name, data, kind) {
        for (const [key, file] of this.sessionFiles) {
            if (file.name === name && file.kind === kind && sameBytes(file.data, data)) return `session:${key}`;
        }
        const key = `${this.nextSessionFileId++}/${name}`;
        this.sessionFiles.set(key, { name, data, kind });
        this.dispatchEvent(new FilesChangedEvent());
        return `session:${key}`;
    }

    /** A disc image from this computer, into a drive; the URL cannot name it, so it is unnamed there. */
    loadDiscFile(name, data, driveIndex, entry) {
        const loadedDisc = disc.discFor(name, data, undefined, this.drives.layoutForDrive(driveIndex));
        // Local file: retain the image bytes for embedding in save-to-file snapshots.
        loadedDisc.setOriginalImage(data);
        const ref = this.rememberFile(name, data, "disc");
        this.slots.put(this.slots.drive(driveIndex), loadedDisc, ref, { inUrl: false, entry });
        return ref;
    }

    /** A tape image from this computer, into the deck; likewise unnamed in the URL. */
    async loadTapeFile(name, data, entry) {
        const tape = await loadTapeFromData(name, data, this.model);
        const ref = this.rememberFile(name, data, "tape");
        this.slots.put(this.slots.deck, tape, ref, { inUrl: false, entry });
        return ref;
    }

    async loadDiscImage(discImage, layout = DiscLayout.auto) {
        if (!discImage) return null;
        const { image } = splitImage(discImage);
        const route = routeOf(discImage);
        if (route === "browser") return this.browserSource(image, layout);
        if (route === "drive") {
            const [, id, name = "(unknown)"] = image.match(/([^/]+)\/?(.*)/) ?? [null, image];
            return this.driveSource({ name, id }, layout);
        }
        // TODO(#822) come up with a decent UX for passing an 'onChange' parameter to each of these.
        // Consider:
        // * hashing contents and making a local disc image named by original disc hash, save by that, and offer
        //   to load the modified disc on load.
        // * popping up a message that notes the disc has changed, and offers a way to make a local image
        // * Dialog box (ugh) saying "is this ok?"
        const { name, data, ignored } = await this.resolver.resolve("disc", discImage);
        this.noteIgnoredFiles(name, ignored);
        const loaded = await failingFor(LoadFailures.badImage, () => disc.discFor(name, data, undefined, layout));
        if (route === "session") loaded.setOriginalImage(data);
        return loaded;
    }

    async loadTapeImage(tapeImage) {
        if (!tapeImage) return null;
        const { name, data, ignored } = await this.resolver.resolve("tape", tapeImage);
        this.noteIgnoredFiles(name, ignored);
        return failingFor(LoadFailures.badImage, () => loadTapeFromData(name, data, this.model));
    }

    noteIgnoredFiles(name, ignored) {
        if (!ignored.length) return;
        this.onNotice({
            message: `Loaded ${name}. The archive also holds ${ignored.join(", ")}, and only one file is loaded from it.`,
            title: "Archive",
        });
    }
}
