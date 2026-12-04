import * as disc from "../fdc.js";
import { DiscLayout } from "../disc.js";

/**
 * What a snapshot needs to put the same discs back: their URL references
 * where they have one, the image bytes where they do not, and CRCs for
 * saying when a source has changed underneath a state.
 */
export function snapshotMedia(slots) {
    const manifest = {};
    for (const slot of slots.driveSlots) {
        const driveDisc = slot.media;
        if (!driveDisc) continue;
        const discKey = slot.index === 0 ? "disc1" : "disc2";
        // A disc with its bytes to hand is embedded below; anything else is known by its reference,
        // which the page's own boot disc has even though the URL does not name it.
        if (!driveDisc.originalImageData && slot.ref) manifest[discKey] = slot.ref;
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
 * Puts back the discs `savedMedia`, a snapshot's media manifest, names into `media`'s slots, before the snapshot's
 * own state goes over them. Throws, leaving the drives as they were, when a disc cannot be put back as it was saved.
 */
export async function reloadSnapshotMedia({ media, model, fdc }, savedMedia) {
    // A state saved by a drive-less Atom can name the page's default disc in its hidden drive 0.
    if (!savedMedia || !model.hasDiscDrives) return;
    for (let driveIndex = 0; driveIndex < 2; driveIndex++) {
        const discKey = driveIndex === 0 ? "disc1" : "disc2";
        const imageDataKey = discKey + "ImageData";
        const crcKey = discKey + "Crc32";

        // A snapshot from before layout detection has no field, and was contiguous.
        const layout = savedMedia[discKey + "Layout"] ?? DiscLayout.contiguous;

        let loadedDisc = null;
        if (savedMedia[discKey]) {
            // URL-based disc — reload from source
            loadedDisc = await media.loadDiscImage(savedMedia[discKey], layout);
        } else if (savedMedia[imageDataKey]) {
            // Locally-loaded disc — reconstruct from embedded image data
            const imageData =
                savedMedia[imageDataKey] instanceof Uint8Array
                    ? savedMedia[imageDataKey]
                    : new Uint8Array(Object.values(savedMedia[imageDataKey]));
            const discName = savedMedia[discKey + "Name"] || "snapshot.ssd";
            loadedDisc = disc.discFor(discName, imageData, undefined, layout);
            // Retain the image bytes so subsequent saves can re-embed them.
            loadedDisc.setOriginalImage(imageData);
        }
        if (!loadedDisc) {
            if (savedMedia[crcKey] != null) {
                // A state may name no source (older default-boot saves); the disc
                // already in the drive can still satisfy the CRC, but only laid out
                // the way the state's dirty tracks expect.
                const currentDisc = fdc.drives[driveIndex].disc;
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

        // An embedded disc has no reference, which takes whatever the URL named before out of it.
        media.slots.put(media.slots.drive(driveIndex), loadedDisc, savedMedia[discKey], {
            recent: false,
            entry: "restore",
        });
    }
}
