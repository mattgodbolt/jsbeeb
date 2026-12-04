import {
    addDfsFiles,
    blankDfsSide,
    dfsClashes,
    dfsFullName,
    DfsSectorsPerTrack,
    readDfsCatalogue,
} from "../dfs-catalogue.js";
import { dfsFilesFromHost } from "../dfs-host-files.js";
import { sectorSide, writeSectorSide } from "../disc.js";
import { DriveTracks } from "../url-params.js";
import { errorText } from "../notice.js";

const FortyTrackSectors = 40 * DfsSectorsPerTrack;
const EightyTrackSectors = 80 * DfsSectorsPerTrack;
const MaxListed = 4;

export const DfsDropAnswer = Object.freeze({ add: 0, newDisc: 1 });

const listed = (names) =>
    names.length <= MaxListed
        ? names.join(", ")
        : `${names.slice(0, MaxListed).join(", ")} and ${names.length - MaxListed} more`;
const described = (files) => listed(files.map((file) => `${dfsFullName(file)} (${file.how})`));

/**
 * Ordinary files given to a drive, dropped or picked, go onto a DFS disc: the one in the drive, or a new one in its place, as the
 * user says.
 */
export class DfsDrop {
    /**
     * @param {object} deps
     * @param {import("./media-loader.js").MediaLoader} deps.media
     * @param {import("./drives.js").Drives} deps.drives
     * @param {(message: string, answers: string[], noText: string) => Promise<?number>} deps.choose
     * @param {(message: string, yesText: string, noText: string) => Promise<boolean>} deps.confirm
     */
    constructor({ media, drives, choose, confirm }) {
        this.media = media;
        this.drives = drives;
        this.choose = choose;
        this.confirm = confirm;
    }

    /**
     * @param {{path: string, data: Uint8Array}[]} hostFiles
     * @param {number} driveIndex
     * @param {string} entry how the files were given, for the load's report: `drop` or `file`
     * @returns {Promise<?string>} what was done, in words for a toast; null if the user called it off
     * @throws {Error} saying why, when the files cannot go on a disc in that drive
     */
    async put(hostFiles, driveIndex, entry) {
        const { files, problems } = dfsFilesFromHost(hostFiles);
        if (problems.length) throw new Error(`Nothing was written. ${problems.join(" ")}`);
        if (!files.length) throw new Error("There were no files to put on a disc.");
        // What would stop the files going on any disc (two of a name, too many, too big) is refused before anything
        // is asked, so that the offer of a new disc is never one that cannot work.
        const newDisc = this.newDisc(driveIndex, files);
        const drive = this.drives.fdc.drives[driveIndex];
        if (drive.spinning) throw new Error(`Drive ${driveIndex} is busy; try again once it has stopped.`);
        const asked = drive.disc;
        const here = asked ? this.addable(asked, files) : null;
        const names = listed(files.map(dfsFullName));
        if (here?.catalogue) {
            const title = here.catalogue.title ? `"${here.catalogue.title}"` : "the disc";
            const answer = await this.choose(
                `Add ${names} to ${title} in drive ${driveIndex}, or put them on a new disc in its place?`,
                ["Add to this disc", "New disc"],
                "Cancel",
            );
            if (answer === DfsDropAnswer.add) return this.addTo(driveIndex, drive, here, files);
            if (answer !== DfsDropAnswer.newDisc) return null;
        } else if (here) {
            const replace = await this.confirm(
                `${names} cannot be added to the disc in drive ${driveIndex}. ${here.reason} ` +
                    "Put them on a new disc in its place?",
                "New disc",
                "Cancel",
            );
            if (!replace) return null;
        }
        this.checkUnchanged(driveIndex, drive, asked);
        this.media.loadDiscFile(newDisc.name, newDisc.image, driveIndex, entry);
        return `Put ${described(files)} on a new disc, ${newDisc.name}, in drive ${driveIndex}.`;
    }

    /**
     * Whether `files` would go onto side 0 of `disc`, found out before the user is asked, so that a disc they cannot
     * go on is never offered.
     *
     * @returns {{disc?: object, catalogue?: object, reason?: string}} the disc and its catalogue, or why not
     */
    addable(disc, files) {
        if (disc.writeProtected) return { reason: "It is write protected." };
        let side;
        try {
            side = sectorSide(disc, false);
        } catch {
            return { reason: "It has sectors a DFS disc could not: it may be ADFS, or copy protected." };
        }
        try {
            addDfsFiles(side, files);
        } catch (error) {
            return { reason: errorText(error) };
        }
        return { disc, catalogue: readDfsCatalogue(side) };
    }

    /** The machine may have run while a dialog faded, so the drive is looked at again rather than trusted. */
    checkUnchanged(driveIndex, drive, asked) {
        if (this.media.slots.drive(driveIndex).media !== asked || drive.spinning)
            throw new Error(`Drive ${driveIndex} was used while the question was up; nothing was written.`);
    }

    async addTo(driveIndex, drive, { disc, catalogue }, files) {
        const clashes = dfsClashes(catalogue, files).map(dfsFullName);
        if (clashes.length && !(await this.confirm(`Replace ${listed(clashes)} on the disc?`, "Replace", "Cancel")))
            return null;
        this.checkUnchanged(driveIndex, drive, disc);
        const written = addDfsFiles(sectorSide(disc, false), files);
        const slot = this.media.slots.drive(driveIndex);
        this.media.slots.rewrite(slot, () => writeSectorSide(disc, false, written));
        return `Added ${described(files)} to the disc in drive ${driveIndex}.`;
    }

    /** @returns {{name: string, image: Uint8Array}} a new disc holding `files`, sized for the drive */
    newDisc(driveIndex, files) {
        const sectors =
            this.drives.driveTracks[driveIndex] === DriveTracks.forty ? FortyTrackSectors : EightyTrackSectors;
        const title = files[0].name;
        return { name: `${title.replaceAll("/", ".")}.ssd`, image: addDfsFiles(blankDfsSide(title, sectors), files) };
    }
}
