import { vi } from "vitest";

import { MediaSlots } from "../../src/web/media-slots.js";
import { Drives } from "../../src/web/drives.js";
import { RecentMedia } from "../../src/web/media-catalogue.js";
import { DriveTracks } from "../../src/url-params.js";
import { fakeFdc } from "../unit/helpers.js";

const describedAs = (ref, kind, title, source) => ({ ref, kind, title, publisher: "", detail: "", source });
/** Descriptors for the media slots' tests: an archive disc and tape, and a file opened this session. */
export const SlotMedia = {
    elite: describedAs("sth:Games/Elite.zip", "disc", "Elite", "sth"),
    chuckie: describedAs("sth:AnF/Chuckie.zip", "tape", "Chuckie", "sth"),
    opened: describedAs("session:mine.ssd", "disc", "mine.ssd", "session"),
};

/**
 * Real media slots and drives on a fake FDC (`fdc`, if given) and deck, with a loader whose fetches each test decides.
 * `loadFailures` collects what the slots report failing to load, as `[description, error]`.
 */
export function slotsOnFakes({ fdc = fakeFdc() } = {}) {
    const tapeInterface = { tape: undefined, setTape: vi.fn((tape) => (tapeInterface.tape = tape)) };
    const loader = { loadDiscImage: vi.fn(), loadTapeImage: vi.fn() };
    const loadFailures = [];
    const drives = new Drives({
        fdc,
        hasDiscDrives: true,
        driveTracks: [DriveTracks.auto, DriveTracks.auto],
        onNotice: () => {},
    });
    const slots = new MediaSlots({
        loader,
        drives,
        processor: { fdc, tapeInterface },
        recent: new RecentMedia(() => window.localStorage),
        onLoadFailure: (...failure) => loadFailures.push(failure),
    });
    return { fdc, tapeInterface, loader, drives, slots, loadFailures };
}
