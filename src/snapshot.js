import { deflate } from "pako";
import { findModel, tubeModelFor } from "./models.js";
import { gzipCodec, inflate, isGzip } from "./archive.js";
import { DiscLayout } from "./disc.js";
import { discFor } from "./fdc.js";

const SnapshotFormat = "jsbeeb-snapshot";
const SnapshotVersion = 4;

const CompressedArrayEncoding = "deflate";
// Smaller arrays (registers, palettes) gain too little to pay for a deflate call and its header.
const CompressArraysFromBytes = 1024;
// A session's join waits on this; the default level 6 takes over twice as long to save a sixth of the bytes.
const ArrayCompressionLevel = 1;
// String.fromCharCode takes its bytes as arguments, so a large array goes in chunks.
const Base64ChunkBytes = 8192;

/**
 * Whether a snapshot was taken on a machine with a second processor fitted.
 * Nothing before version 3 captured tube state, so those snapshots are always host-only.
 */
export function hasCoProcessor(snapshot) {
    return !!snapshot.coProcessor;
}

/**
 * Check if two model names resolve to the same model (accounting for
 * synonyms and old names). Used to decide whether a page reload is
 * needed when loading a snapshot saved under a different model name.
 */
export function isSameModel(nameA, nameB) {
    if (nameA === nameB) return true;
    const a = findModel(nameA);
    const b = findModel(nameB);
    return a !== null && a === b;
}

// Map of TypedArray constructor names for deserialization
const TypedArrayConstructors = {
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Int32Array,
    Float32Array,
    Float64Array,
};

/**
 * Create a snapshot of the emulator state for save-to-file.
 * Disc track pulse data is stripped — on restore, the discs are reloaded
 * from the source references in the `media` field. (The in-memory rewind
 * path uses cpu.snapshotState() directly, which retains full disc data.)
 * @param {import('./6502.js').Cpu6502} cpu
 * @param {object} model - the model definition object
 * @param {object} [media] - optional media source references (disc1, disc2)
 * @returns {object} snapshot object
 */
export function createSnapshot(cpu, model, media) {
    const state = cpu.snapshotState();
    // Strip clean disc track data from the save-to-file snapshot.
    // The FDC/drive mechanical state is kept; only clean tracks
    // (which can be reloaded from the disc image) are removed.
    // Dirty tracks (written since disc load) are kept as an overlay.
    if (state.fdc && state.fdc.drives) {
        for (const drive of state.fdc.drives) {
            if (drive.disc) {
                const dirtyTracks = {};
                for (const key of Object.keys(drive.disc.tracks)) {
                    const [sideStr, trackNumStr] = key.split(":");
                    const isSideUpper = sideStr === "true";
                    const trackNum = parseInt(trackNumStr, 10);
                    const dirtyKey = trackNum | (isSideUpper ? 0x100 : 0);
                    if (drive.disc._everDirtyTracks && drive.disc._everDirtyTracks.has(dirtyKey)) {
                        dirtyTracks[key] = drive.disc.tracks[key];
                    }
                }
                drive.disc.tracks = {};
                drive.disc.dirtyTracks = dirtyTracks;
                // Clean up internal-only fields not needed in serialized state
                delete drive.disc._everDirtyTracks;
                delete drive.disc._originalImageData;
                delete drive.disc._originalImageCrc32;
            }
        }
    }
    const snapshot = {
        format: SnapshotFormat,
        version: SnapshotVersion,
        model: model.name,
        // The model name cannot distinguish a Turbo from a plain Master: the co-processor is
        // emulation config rather than part of the model.
        coProcessor: cpu.hasTube,
        ...(cpu.hasTube && { coProcessorModel: cpu.config.tube.name }),
        timestamp: new Date().toISOString(),
        state,
    };
    if (media) snapshot.media = media;
    return snapshot;
}

/**
 * Why the snapshot was taken of another kind of machine than this one, or null if it was not: another model, or
 * another co-processor, the one sold for the model when the snapshot does not name it.
 * @param {import('./6502.js').Cpu6502} cpu
 * @param {object} model - the current model definition
 * @param {object} snapshot
 * @returns {string | null}
 */
export function machineMismatch(cpu, model, snapshot) {
    if (!isSameModel(snapshot.model, model.name)) {
        return `Model mismatch: snapshot is for "${snapshot.model}" but current model is "${model.name}"`;
    }
    if (hasCoProcessor(snapshot) !== cpu.hasTube) {
        const fitted = (yes) => (yes ? "with a second processor" : "without a second processor");
        return (
            `Co-processor mismatch: snapshot was taken ${fitted(hasCoProcessor(snapshot))} ` +
            `but this machine is ${fitted(cpu.hasTube)}`
        );
    }
    const savedTube = snapshot.coProcessorModel ?? tubeModelFor(model).name;
    if (cpu.hasTube && savedTube !== cpu.config.tube.name) {
        return `Co-processor mismatch: snapshot was taken with a ${savedTube} but this machine has a ${cpu.config.tube.name}`;
    }
    return null;
}

/**
 * Throws unless the snapshot is one restoreSnapshot can put into this machine: a known format and version, taken of
 * a machine like this one (see machineMismatch).
 * @param {import('./6502.js').Cpu6502} cpu
 * @param {object} model - the current model definition
 * @param {object} snapshot
 */
export function assertSnapshotFits(cpu, model, snapshot) {
    if (snapshot.format !== SnapshotFormat) {
        throw new Error(`Unknown snapshot format: ${snapshot.format}`);
    }
    if (snapshot.version > SnapshotVersion) {
        throw new Error(`Snapshot version ${snapshot.version} is newer than supported version ${SnapshotVersion}`);
    }
    const mismatch = machineMismatch(cpu, model, snapshot);
    if (mismatch) throw new Error(mismatch);
}

/**
 * Restore emulator state from a snapshot.
 * @param {import('./6502.js').Cpu6502} cpu
 * @param {object} model - the current model definition
 * @param {object} snapshot
 * @throws {Error} if the snapshot does not fit the machine (see assertSnapshotFits)
 */
export function restoreSnapshot(cpu, model, snapshot) {
    assertSnapshotFits(cpu, model, snapshot);
    cpu.restoreState(snapshot.state);
}

const discKeyFor = (driveIndex) => (driveIndex === 0 ? "disc1" : "disc2");

/**
 * What a snapshot needs to put the same discs back: their references where they have one, the image bytes where
 * they do not, and CRCs for saying when a source has changed underneath a state.
 * @param {Iterable<{index: number, media: object|null, ref: string|undefined}>} drives each drive's disc and the
 *   reference it was loaded by, as the page's drive slots hold them
 * @returns {object|undefined} the snapshot's `media`
 */
export function snapshotMedia(drives) {
    const manifest = {};
    for (const { index, media: driveDisc, ref } of drives) {
        if (!driveDisc) continue;
        const discKey = discKeyFor(index);
        // A disc with its bytes to hand is embedded below; anything else is known by its reference,
        // which the page's own boot disc has even though the URL does not name it.
        if (!driveDisc.originalImageData && ref) manifest[discKey] = ref;
        if (driveDisc.originalImageCrc32 == null) continue;
        const crcKey = discKey + "Crc32";
        manifest[crcKey] = driveDisc.originalImageCrc32;
        // The snapshot's dirty tracks are indexed by physical track, so restoring has to lay
        // the disc out the way this one was rather than work it out again.
        manifest[discKey + "Layout"] = driveDisc.is40Track ? DiscLayout.expanded40 : DiscLayout.contiguous;
        if (!manifest[discKey] && driveDisc.originalImageData) {
            manifest[discKey + "ImageData"] = driveDisc.originalImageData;
            manifest[discKey + "Name"] = driveDisc.name;
        }
    }
    return Object.keys(manifest).length > 0 ? manifest : undefined;
}

/**
 * Puts the discs a snapshot's `media` names back in the drives, for restoreSnapshot to lay the snapshot's dirty
 * tracks over. Throws when a disc cannot be put back as it was saved, leaving the drives done before it changed.
 * @param {object} model - the current model definition
 * @param {object|undefined} savedMedia - the snapshot's `media`
 * @param {object} drives
 * @param {(ref: string, layout: string) => Promise<object|null>} drives.load - the disc a reference names, laid out
 * @param {(driveIndex: number) => object|undefined} drives.current - the disc in a drive now
 * @param {(driveIndex: number, disc: object, ref: string|undefined) => void} drives.insert - puts a disc in a drive
 *   with the reference it came from, which an embedded disc has none of
 */
export async function reloadSnapshotDiscs(model, savedMedia, { load, current, insert }) {
    // A state saved by a drive-less Atom can name the page's default disc in its hidden drive 0.
    if (!savedMedia || !model.hasDiscDrives) return;
    for (let driveIndex = 0; driveIndex < 2; driveIndex++) {
        const discKey = discKeyFor(driveIndex);
        const imageDataKey = discKey + "ImageData";
        const crcKey = discKey + "Crc32";

        // A snapshot from before layout detection has no field, and was contiguous.
        const layout = savedMedia[discKey + "Layout"] ?? DiscLayout.contiguous;

        let loadedDisc = null;
        if (savedMedia[discKey]) {
            loadedDisc = await load(savedMedia[discKey], layout);
        } else if (savedMedia[imageDataKey]) {
            const imageData =
                savedMedia[imageDataKey] instanceof Uint8Array
                    ? savedMedia[imageDataKey]
                    : new Uint8Array(Object.values(savedMedia[imageDataKey]));
            const discName = savedMedia[discKey + "Name"] || "snapshot.ssd";
            loadedDisc = discFor(discName, imageData, undefined, layout);
            // Retain the image bytes so subsequent saves can re-embed them.
            loadedDisc.setOriginalImage(imageData);
        }
        if (!loadedDisc) {
            if (savedMedia[crcKey] != null) {
                // A state may name no source (older default-boot saves); the disc
                // already in the drive can still satisfy the CRC, but only laid out
                // the way the state's dirty tracks expect.
                const currentDisc = current(driveIndex);
                const currentLayout = currentDisc?.is40Track ? DiscLayout.expanded40 : DiscLayout.contiguous;
                if (currentDisc && currentDisc.originalImageCrc32 === savedMedia[crcKey] && currentLayout === layout)
                    continue;
                const problem = savedMedia[discKey]
                    ? `The disc for drive ${driveIndex} (${savedMedia[discKey]}) could not be reloaded`
                    : `This state does not record where the disc in drive ${driveIndex} came from`;
                throw new Error(
                    `${problem}, and the drive does not hold a matching disc. ` +
                        `Load the right disc, then load the state again.`,
                );
            }
            continue;
        }

        // A disc that keeps its changes at its source has moved on by design; the state's own
        // dirty tracks go back over it.
        if (
            !loadedDisc.savesChanges &&
            savedMedia[crcKey] != null &&
            loadedDisc.originalImageCrc32 != null &&
            loadedDisc.originalImageCrc32 !== savedMedia[crcKey]
        ) {
            throw new Error(
                `${loadedDisc.name} has changed since this state was saved, so the state cannot be restored over it.`,
            );
        }

        insert(driveIndex, loadedDisc, savedMedia[discKey]);
    }
}

function bytesToBase64(bytes) {
    const parts = [];
    for (let i = 0; i < bytes.length; i += Base64ChunkBytes) {
        parts.push(String.fromCharCode(...bytes.subarray(i, i + Base64ChunkBytes)));
    }
    return btoa(parts.join(""));
}

function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

// A copy, because a view straight onto the bytes' buffer could start at an offset the element size does not divide.
function bytesToTypedArray(bytes, Constructor) {
    const elementSize = Constructor.BYTES_PER_ELEMENT;
    if (bytes.length % elementSize !== 0) {
        throw new Error(
            `Data length (${bytes.length} bytes) is not a multiple of ${Constructor.name} element size (${elementSize})`,
        );
    }
    const result = new Constructor(bytes.length / elementSize);
    new Uint8Array(result.buffer).set(bytes);
    return result;
}

function encodeTypedArray(array) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const type = array.constructor.name;
    if (bytes.length < CompressArraysFromBytes) return { __typedArray: true, type, data: bytesToBase64(bytes) };
    return {
        __typedArray: true,
        type,
        encoding: CompressedArrayEncoding,
        data: bytesToBase64(deflate(bytes, { level: ArrayCompressionLevel })),
    };
}

function decodeTypedArray({ type, encoding, data }) {
    const Constructor = TypedArrayConstructors[type];
    if (!Constructor) {
        throw new Error(`Unknown TypedArray type: ${type}`);
    }
    if (encoding === undefined) return bytesToTypedArray(base64ToBytes(data), Constructor);
    if (encoding !== CompressedArrayEncoding) {
        throw new Error(`Unknown TypedArray encoding: ${encoding}`);
    }
    return bytesToTypedArray(inflate(base64ToBytes(data)), Constructor);
}

/**
 * Serialize a snapshot to a JSON string, converting TypedArrays to base64, deflating the large ones first.
 * @param {object} snapshot
 * @returns {string} JSON string
 */
export function snapshotToJSON(snapshot) {
    return JSON.stringify(snapshot, (key, value) =>
        ArrayBuffer.isView(value) && !(value instanceof DataView) ? encodeTypedArray(value) : value,
    );
}

/**
 * Deserialize a snapshot from a JSON string, converting base64 back to TypedArrays.
 * @param {string} json
 * @returns {object} snapshot object
 */
export function snapshotFromJSON(json) {
    return JSON.parse(json, (key, value) => (value && value.__typedArray ? decodeTypedArray(value) : value));
}

/**
 * Converts a snapshot to the bytes of a save file, which is gzipped JSON.
 * @param {object} snapshot
 * @returns {Promise<Uint8Array>}
 */
export function snapshotToFile(snapshot) {
    return gzipCodec.compress(snapshotToJSON(snapshot));
}

/**
 * Reads the snapshot from a save file's bytes.
 * @param {Uint8Array | ArrayBuffer} file the file, gzipped or plain JSON
 * @returns {Promise<object>}
 */
export async function snapshotFromFile(file) {
    const bytes = new Uint8Array(file);
    return snapshotFromJSON(isGzip(bytes) ? await gzipCodec.decompress(bytes) : new TextDecoder().decode(bytes));
}
