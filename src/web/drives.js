import { DiscLayout, toSsdOrDsd } from "../disc.js";
import { toHfe } from "../disc-hfe.js";
import { NoticeKind } from "../notice.js";
import { downloadDriveData } from "./dom-utils.js";
import { DriveTracks } from "../url-params.js";

/** The 40/80 switch's label for a drive stepping `tracksPerStep` physical tracks per logical one. */
export const tracksLabel = (tracksPerStep) => (tracksPerStep === 2 ? "40" : "80");
export const tracksPerStepOf = (label) => (label === "40" ? 2 : 1);

/** A drive's 40/80 track switch has moved or been pinned where it stands. */
export class TracksChangedEvent extends Event {
    static type = "tracks-changed";

    /** @param {number} driveIndex */
    constructor(driveIndex) {
        super(TracksChangedEvent.type);
        /** @type {number} */
        this.driveIndex = driveIndex;
    }
}

/**
 * The disc drives as the page sees them: putting a disc in and taking it out,
 * each drive's 40/80 track switch, and downloading what a drive holds.
 */
export class Drives extends EventTarget {
    constructor({ fdc, hasDiscDrives, driveTracks, onNotice }) {
        super();
        this.onNotice = onNotice;
        this.fdc = fdc;
        this.hasDiscDrives = hasDiscDrives;
        this.driveTracks = [...driveTracks];
        this.saidWritesAreNotKept = false;

        for (const driveIndex of [0, 1]) {
            const fixed = this.tracksPerStepForDrive(driveIndex);
            if (fixed !== undefined) fdc.drives[driveIndex].tracksPerStep = fixed;
        }
    }

    /** @returns {import("../disc.js").Disc|null} the disc in the drive, saying so when there is nothing to download */
    discToDownload(driveIndex) {
        const disc = this.fdc.drives[driveIndex].disc;
        if (!disc) this.onNotice({ message: `There is no disc in drive ${driveIndex} to download.`, title: "Disc" });
        return disc ?? null;
    }

    /**
     * A drive's disc as a sector image, asking `confirm` first when a track would not fit one.
     *
     * @param {number} driveIndex
     * @param {{ confirm: (message: string, yes: string, no: string) => Promise<boolean> }} asking
     * @returns {Promise<Uint8Array|null>} the image, or null when there is none to give
     */
    async sectorImage(driveIndex, { confirm }) {
        const disc = this.discToDownload(driveIndex);
        if (!disc) return null;
        try {
            return toSsdOrDsd(disc);
        } catch (e) {
            const question = `${e.message} Save it as HFE to keep everything. Save anyway, losing what will not fit?`;
            if (await confirm(question, "Save anyway", "Cancel")) return toSsdOrDsd(disc, { force: true });
            return null;
        }
    }

    /** Downloads a drive's disc as a sector image, asking as sectorImage does if a flux-only track would be lost. */
    async downloadSsdOrDsd(driveIndex, asking) {
        const image = await this.sectorImage(driveIndex, asking);
        if (!image) return;
        const disc = this.fdc.drives[driveIndex].disc;
        const downloadName = disc.name || `disc${driveIndex}`;
        downloadDriveData(image, downloadName, disc.isDoubleSided ? ".dsd" : ".ssd");
    }

    /** Downloads a drive's disc as HFE, the format that keeps every flux transition. */
    downloadHfe(driveIndex) {
        const disc = this.discToDownload(driveIndex);
        if (!disc) return;
        const downloadName = disc.name || `disc${driveIndex}`;
        downloadDriveData(toHfe(disc), downloadName, ".hfe");
    }

    /** @returns {string} the DiscLayout to load an image for this drive with */
    layoutForDrive(driveIndex) {
        return this.driveTracks[driveIndex] === DriveTracks.eighty ? DiscLayout.contiguous : DiscLayout.auto;
    }

    /** @returns {Number|undefined} the tracksPerStep the user fixed this drive at, if they fixed one */
    tracksPerStepForDrive(driveIndex) {
        if (this.driveTracks[driveIndex] === DriveTracks.auto) return undefined;
        return tracksPerStepOf(this.driveTracks[driveIndex]);
    }

    /**
     * Throws a drive's 40/80 switch: the disc in it now is read at that pitch, and so is
     * whatever is put in next, until the switch is thrown again.
     */
    setTracksPerStep(driveIndex, tracksPerStep) {
        const drive = this.fdc.drives[driveIndex];
        const setting = tracksLabel(tracksPerStep);
        if (drive.tracksPerStep === tracksPerStep && this.driveTracks[driveIndex] === setting) return;
        drive.tracksPerStep = tracksPerStep;
        this.driveTracks[driveIndex] = setting;
        this.dispatchEvent(new TracksChangedEvent(driveIndex));
    }

    /**
     * A restored state has set the drive's pitch behind the switch's back. A switch the user
     * pinned follows it, so the switch and the drive agree; one on auto has nothing to say.
     */
    followRestoredPitch(driveIndex) {
        if (this.tracksPerStepForDrive(driveIndex) !== undefined)
            this.setTracksPerStep(driveIndex, this.fdc.drives[driveIndex].tracksPerStep);
    }

    putDiscIn(driveIndex, loadedDisc) {
        if (!this.hasDiscDrives) throw new Error("This machine has no disc drives");
        const drive = this.fdc.drives[driveIndex];
        const fixed = this.tracksPerStepForDrive(driveIndex);
        const was = drive.tracksPerStep;
        this.fdc.loadDisc(driveIndex, loadedDisc, fixed);
        this.noteUnsavedWrites(loadedDisc);
        // A switch the user fixed does not move, so anything it does is not news.
        if (fixed === undefined && drive.tracksPerStep !== was) this.noteDriveTracks(driveIndex, loadedDisc.name);
    }

    eject(driveIndex) {
        this.fdc.loadDisc(driveIndex, undefined, this.tracksPerStepForDrive(driveIndex));
    }

    noteUnsavedWrites(loadedDisc) {
        if (loadedDisc.savesChanges || this.saidWritesAreNotKept) return;
        loadedDisc.notifyOnFirstTrackWrite(() => {
            if (this.saidWritesAreNotKept) return;
            this.saidWritesAreNotKept = true;
            this.onNotice({
                message: `Changes to ${loadedDisc.name} are not saved.`,
                kind: NoticeKind.unsavedChanges,
                title: "Disc",
                quietKey: "quietDiscNotSaved",
            });
        });
    }

    noteDriveTracks(driveIndex, discName) {
        const tracks = tracksLabel(this.fdc.drives[driveIndex].tracksPerStep);
        this.onNotice({
            message: `Drive ${driveIndex} switched to ${tracks} track for ${discName}.`,
            title: "Disc drive",
            quietKey: "quietDriveTracks",
        });
    }
}
