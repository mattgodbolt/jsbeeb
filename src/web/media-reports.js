import { note } from "./analytics.js";
import { mediaLabel, sourceKey } from "./analytics-filters.js";
import { LoadFailures } from "../loader.js";
import { LoadResult, MediaLoadEvent, SlotInstalledEvent } from "./media-slots.js";
import { TracksChangedEvent } from "./drives.js";

/**
 * What the full site makes of the media slots' and drives' reports: the URL names what each slot holds and where a
 * drive's 40/80 switch is pinned, and analytics hears how each load ended.
 */
export function followMedia({ slots, drives }, urlState) {
    drives.addEventListener(TracksChangedEvent.type, ({ driveIndex }) =>
        urlState.set({ [`drive${driveIndex}Tracks`]: drives.driveTracks[driveIndex] }),
    );
    slots.addEventListener(SlotInstalledEvent.type, ({ slot }) => {
        // A URL that already says as much is left alone, so a load it asked for makes no history.
        const named = slot.inUrl ? slot.ref : undefined;
        if (slot.namedInUrl(urlState.params) !== named) urlState.set(slot.urlParams());
    });
    slots.addEventListener(MediaLoadEvent.type, ({ slot, entry, ref, source, result, error }) => {
        const mediaSource = ref ? sourceKey(ref) : source;
        note("media_load", {
            media_source: mediaSource,
            kind: slot.kind,
            slot: slot.id,
            entry,
            ref: mediaLabel(ref),
            result,
        });
        if (result === LoadResult.failed)
            note("load_failed", {
                media_source: mediaSource,
                kind: slot.kind,
                reason: error?.loadFailure ?? LoadFailures.other,
            });
    });
}
