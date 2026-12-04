import { addDfsFiles, blankDfsSide, dfsClashes, dfsFullName, readDfsCatalogue } from "../dfs-catalogue.js";
import { dfsFilesFromHost } from "../dfs-host-files.js";
import { sectorSide, writeSectorSide } from "../disc.js";
import { DriveTracks } from "../url-params.js";

const FortyTrackSectors = 400;
const EightyTrackSectors = 800;
const MaxListed = 4;

export const DfsDropAnswer = Object.freeze({ add: 0, newDisc: 1 });

const listed = (names) =>
    names.length <= MaxListed
        ? names.join(", ")
        : `${names.slice(0, MaxListed).join(", ")} and ${names.length - MaxListed} more`;
const described = (files) => listed(files.map((file) => `${dfsFullName(file)} (${file.how})`));

/**
 * Ordinary files dropped on a drive go onto a DFS disc: the one in the drive, or a new one in its place, as the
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
     * @returns {Promise<?string>} what was done, in words for a toast; null if the user called it off
     * @throws {Error} saying why, when the files cannot go on a disc in that drive
     */
    async put(hostFiles, driveIndex) {
        const { files, problems } = dfsFilesFromHost(hostFiles);
        if (problems.length) throw new Error(`Nothing was written. ${problems.join(" ")}`);
        if (!files.length) throw new Error("There were no files in what was dropped.");
        const drive = this.drives.fdc.drives[driveIndex];
        if (drive.spinning) throw new Error(`Drive ${driveIndex} is busy; drop the files again once it has stopped.`);
        const here = drive.disc ? this.addable(drive.disc) : null;
        const names = listed(files.map(dfsFullName));
        if (here?.catalogue) {
            const title = here.catalogue.title ? `"${here.catalogue.title}"` : "the disc";
            const answer = await this.choose(
                `Add ${names} to ${title} in drive ${driveIndex}, or put them on a new disc in its place?`,
                ["Add to this disc", "New disc"],
                "Cancel",
            );
            if (answer === DfsDropAnswer.add) return this.addTo(driveIndex, here, files);
            if (answer !== DfsDropAnswer.newDisc) return null;
        } else if (here) {
            const newDisc = await this.confirm(
                `${names} cannot be added to the disc in drive ${driveIndex}: ${here.reason} Put them on a new disc in its place?`,
                "New disc",
                "Cancel",
            );
            if (!newDisc) return null;
        }
        return this.putOnNewDisc(driveIndex, files);
    }

    /** @returns {{disc?: object, side?: Uint8Array, catalogue?: object, reason?: string}} its side 0, or why not */
    addable(disc) {
        if (disc.writeProtected) return { reason: "it is write protected." };
        let side;
        try {
            side = sectorSide(disc, false);
        } catch {
            return { reason: "it has sectors a DFS disc could not, copy protection perhaps." };
        }
        const catalogue = readDfsCatalogue(side);
        return catalogue ? { disc, side, catalogue } : { reason: "it has no DFS catalogue." };
    }

    async addTo(driveIndex, { disc, side, catalogue }, files) {
        const clashes = dfsClashes(catalogue, files).map(dfsFullName);
        if (clashes.length && !(await this.confirm(`Replace ${listed(clashes)} on the disc?`, "Replace", "Cancel")))
            return null;
        const written = addDfsFiles(side, files);
        const slot = this.media.slots.drive(driveIndex);
        if (slot.media !== disc)
            throw new Error(`The disc in drive ${driveIndex} was changed while the question was up.`);
        this.media.slots.rewrite(slot, () => writeSectorSide(disc, false, written));
        return `Added ${described(files)} to the disc in drive ${driveIndex}.`;
    }

    putOnNewDisc(driveIndex, files) {
        const sectors =
            this.drives.driveTracks[driveIndex] === DriveTracks.forty ? FortyTrackSectors : EightyTrackSectors;
        const title = files[0].name;
        const image = addDfsFiles(blankDfsSide(title, sectors), files);
        const name = `${title.replaceAll("/", ".")}.ssd`;
        this.media.loadDiscFile(name, image, driveIndex, "drop");
        return `Put ${described(files)} on a new disc, ${name}, in drive ${driveIndex}.`;
    }
}
