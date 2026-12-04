import { reloadSnapshotDiscs } from "../snapshot.js";

/**
 * Puts back the discs `savedMedia`, a snapshot's media manifest, names into `media`'s slots, before the snapshot's
 * own state goes over them. Throws when a disc cannot be put back as it was saved, leaving that drive as it was.
 */
export async function reloadSnapshotMedia({ media, model, fdc }, savedMedia) {
    await reloadSnapshotDiscs(model, savedMedia, {
        load: (ref, layout) => media.loadDiscImage(ref, layout),
        current: (driveIndex) => fdc.drives[driveIndex].disc,
        // An embedded disc has no reference, which takes whatever the URL named before out of it.
        insert: (driveIndex, disc, ref) =>
            media.slots.put(media.slots.drive(driveIndex), disc, ref, { recent: false, entry: "restore" }),
    });
}
