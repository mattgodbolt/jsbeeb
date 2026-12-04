// Acorn DFS's catalogue, read from and written to one side of a disc held as its sectors in order.
// The layout is the one Acorn DFS 1.2 and its descendants share: http://beebwiki.mdfs.net/Acorn_DFS_disc_format

export const DfsSectorSize = 256;
export const DfsSectorsPerTrack = 10;
export const DfsCatalogueSectors = 2;
export const DfsMaxFiles = 31;
export const DfsEntrySize = 8;
export const DfsNameLength = 7;
export const DfsTitleLength = 12;

// Sector 1's bytes, counted from the start of sector 0.
export const DfsEntryCountOffset = 0x105;
export const DfsSectorCountOffset = 0x106;
const DfsCycleOffset = 0x104;
const DfsBootOptionShift = 4;

// The title's first 8 characters lead sector 0, its last 4 lead sector 1.
const TitleFirstPart = 8;
const TitleSecondPart = DfsTitleLength - TitleFirstPart;

// An entry's name in sector 0: seven characters, then the directory with the locked bit.
const EntryDirectory = 7;
// Its details in sector 1: three 16 bit words, the top two bits of each and of the start sector packed in one byte.
const EntryLoad = 0;
const EntryExec = 2;
const EntryLength = 4;
const EntryHighBits = 6;
const EntryStartSector = 7;
const LoadHighShift = 2;
const LengthHighShift = 4;
const ExecHighShift = 6;
const TwoBits = 3;
const WordBits = 16;

// Watford DFS's 62 file catalogue keeps its second half in sectors 2 and 3, marked by eight &AA bytes.
const WatfordMarker = 0xaa;
const WatfordMarkerLength = 8;

const AddressBits = 18;
const AddressMask = (1 << AddressBits) - 1;
const LockedBit = 0x80;
const DirectoryMask = 0x7f;
const Space = 0x20;
const Delete = 0x7f;

// Characters DFS gives a meaning of its own in a file name, or ends one at.
const ReservedChars = new Set([".", ":", '"', "#", "*", " "]);
const isNameChar = (char) => char > " " && char <= "~" && !ReservedChars.has(char);

/**
 * @typedef {object} DfsFile
 * @property {string} dir the directory character
 * @property {string} name at most 7 characters
 * @property {number} load narrowed to 18 bits when written
 * @property {number} exec narrowed to 18 bits when written
 * @property {boolean} locked
 * @property {Uint8Array} data
 */

/**
 * @typedef {object} DfsEntry
 * @property {string} dir
 * @property {string} name
 * @property {number} load
 * @property {number} exec
 * @property {number} length
 * @property {boolean} locked
 * @property {number} startSector
 */

/** @returns {string} why `name` cannot be a DFS file name, or "" if it can */
export function dfsNameProblem(name) {
    if (!name.length) return "it is empty";
    if (name.length > DfsNameLength) return `DFS names are at most ${DfsNameLength} characters`;
    const bad = [...name].find((char) => !isNameChar(char));
    return bad === undefined ? "" : `DFS names cannot hold "${bad}"`;
}

export const isDfsDirectory = (dir) => dir.length === 1 && isNameChar(dir);

/** `$.NAME`, the way DFS writes a file's full name. */
export const dfsFullName = ({ dir, name }) => `${dir}.${name}`;

// DFS ignores case in names: it compares with bit 5 of every letter cleared.
const sameName = (a, b) => dfsFullName(a).toUpperCase() === dfsFullName(b).toUpperCase();

const sectorsFor = (length) => Math.ceil(length / DfsSectorSize);
const entryAt = (index) => DfsEntrySize * (index + 1);
const word = (bytes, at) => bytes[at] | (bytes[at + 1] << 8);
const highBitsOf = (value, shift) => ((value >> WordBits) & TwoBits) << shift;
const highBitsIn = (byte, shift) => ((byte >> shift) & TwoBits) << WordBits;
const text = (bytes) => String.fromCharCode(...bytes);

/**
 * @param {Uint8Array} side
 * @returns {?{title: string, cycle: number, bootOption: number, sectors: number, files: DfsEntry[]}} null when
 *   the first two sectors do not hold a DFS catalogue
 */
export function readDfsCatalogue(side) {
    if (side.length < DfsCatalogueSectors * DfsSectorSize) return null;
    const entryBytes = side[DfsEntryCountOffset];
    if (entryBytes % DfsEntrySize !== 0 || entryBytes > DfsMaxFiles * DfsEntrySize) return null;
    const titleBytes = [
        ...side.subarray(0, TitleFirstPart),
        ...side.subarray(DfsSectorSize, DfsSectorSize + TitleSecondPart),
    ];
    const title = text(titleBytes.filter((byte) => byte >= Space && byte < Delete)).trimEnd();
    const files = [];
    for (let index = 0; index < entryBytes / DfsEntrySize; ++index) {
        const names = side.subarray(entryAt(index), entryAt(index) + DfsEntrySize);
        const info = side.subarray(DfsSectorSize + entryAt(index), DfsSectorSize + entryAt(index) + DfsEntrySize);
        const high = info[EntryHighBits];
        files.push({
            dir: String.fromCharCode(names[EntryDirectory] & DirectoryMask),
            name: text([...names.subarray(0, DfsNameLength)].map((byte) => byte & DirectoryMask)).trimEnd(),
            locked: (names[EntryDirectory] & LockedBit) !== 0,
            load: word(info, EntryLoad) | highBitsIn(high, LoadHighShift),
            exec: word(info, EntryExec) | highBitsIn(high, ExecHighShift),
            length: word(info, EntryLength) | highBitsIn(high, LengthHighShift),
            startSector: info[EntryStartSector] | ((high & TwoBits) << 8),
        });
    }
    const sectorByte = side[DfsSectorCountOffset];
    return {
        title,
        cycle: side[DfsCycleOffset],
        bootOption: (sectorByte >> DfsBootOptionShift) & TwoBits,
        sectors: ((sectorByte & TwoBits) << 8) | side[DfsSectorCountOffset + 1],
        files,
    };
}

/** The cycle number is two BCD digits, one more each time the catalogue is written. */
function nextCycle(cycle) {
    const decimal = (cycle >> 4) * 10 + (cycle & 0xf);
    const next = (decimal + 1) % 100;
    return ((Math.floor(next / 10) << 4) | (next % 10)) & 0xff;
}

function writeCatalogue(side, { cycle, files }) {
    side.fill(0, DfsEntrySize, DfsSectorSize);
    side.fill(0, DfsSectorSize + DfsEntrySize, DfsCatalogueSectors * DfsSectorSize);
    files.forEach((file, index) => {
        const names = entryAt(index);
        for (let i = 0; i < DfsNameLength; ++i)
            side[names + i] = i < file.name.length ? file.name.charCodeAt(i) : Space;
        side[names + EntryDirectory] = file.dir.charCodeAt(0) | (file.locked ? LockedBit : 0);
        const info = DfsSectorSize + entryAt(index);
        const putWord = (at, value) => side.set([value & 0xff, (value >> 8) & 0xff], info + at);
        putWord(EntryLoad, file.load);
        putWord(EntryExec, file.exec);
        putWord(EntryLength, file.length);
        side[info + EntryHighBits] =
            highBitsOf(file.exec, ExecHighShift) |
            highBitsOf(file.length, LengthHighShift) |
            highBitsOf(file.load, LoadHighShift) |
            ((file.startSector >> 8) & TwoBits);
        side[info + EntryStartSector] = file.startSector & 0xff;
    });
    side[DfsCycleOffset] = cycle;
    side[DfsEntryCountOffset] = files.length * DfsEntrySize;
}

/** @returns {DfsEntry[]} the catalogue's files that `files` would replace */
export function dfsClashes(catalogue, files) {
    return catalogue.files.filter((entry) => files.some((file) => sameName(entry, file)));
}

/**
 * The first gap of `count` sectors after the catalogue, between files placed in `entries`.
 *
 * @returns {number} its first sector, or -1 if there is none
 */
function findGap(entries, count, sectors) {
    const used = entries
        .map(({ startSector, length }) => [startSector, startSector + sectorsFor(length)])
        .sort(([a], [b]) => a - b);
    let free = DfsCatalogueSectors;
    for (const [start, end] of used) {
        if (start - free >= count) return free;
        free = Math.max(free, end);
    }
    return sectors - free >= count ? free : -1;
}

/**
 * Writes `files` onto a copy of `side`, each into the first gap that fits it, replacing a file of the same name.
 * A catalogue with no files that claims no sectors has never been formatted, and gets the whole side.
 *
 * @param {Uint8Array} side the side's sectors in order
 * @param {DfsFile[]} files
 * @returns {Uint8Array}
 * @throws {Error} saying why, leaving `side` as it was, when the files will not all go on
 */
export function addDfsFiles(side, files) {
    const catalogue = readDfsCatalogue(side);
    if (!catalogue) throw new Error("It has no DFS catalogue.");
    const watford = side.subarray(DfsCatalogueSectors * DfsSectorSize).subarray(0, WatfordMarkerLength);
    if (watford.length === WatfordMarkerLength && watford.every((byte) => byte === WatfordMarker))
        throw new Error("It has Watford DFS's second catalogue, which only Watford DFS can add to.");
    for (const file of files) {
        const problem = dfsNameProblem(file.name) || (isDfsDirectory(file.dir) ? "" : "its directory is not valid");
        if (problem) throw new Error(`${dfsFullName(file)} cannot go on a DFS disc: ${problem}.`);
    }
    const twice = files.find((file, index) => files.findIndex((other) => sameName(file, other)) !== index);
    if (twice) throw new Error(`${dfsFullName(twice)} is there twice among the files.`);
    const locked = dfsClashes(catalogue, files).find((entry) => entry.locked);
    if (locked) throw new Error(`${dfsFullName(locked)} is locked on the disc, so it cannot be replaced.`);

    const capacity = Math.floor(side.length / DfsSectorSize);
    const unformatted = catalogue.sectors === 0 && catalogue.files.length === 0;
    const sectors = unformatted ? capacity : Math.min(catalogue.sectors, capacity);
    const kept = catalogue.files.filter((entry) => !files.some((file) => sameName(entry, file)));
    if (kept.length + files.length > DfsMaxFiles) {
        const room = DfsMaxFiles - kept.length;
        throw new Error(
            `A DFS catalogue holds ${DfsMaxFiles} files; there is room for ${room} more, not ${files.length}.`,
        );
    }

    const result = new Uint8Array(side);
    const entries = [...kept];
    for (const file of files) {
        const startSector = findGap(entries, sectorsFor(file.data.length), sectors);
        if (startSector < 0) {
            const free = sectors - DfsCatalogueSectors - entries.reduce((n, e) => n + sectorsFor(e.length), 0);
            throw new Error(
                `There is no room for ${dfsFullName(file)}: it needs ${sectorsFor(file.data.length)} sectors, ` +
                    `and the disc has ${free} free${free ? ", not all of them together" : ""}.`,
            );
        }
        result.set(file.data, startSector * DfsSectorSize);
        entries.push({
            dir: file.dir,
            name: file.name,
            locked: file.locked,
            load: file.load & AddressMask,
            exec: file.exec & AddressMask,
            length: file.data.length,
            startSector,
        });
    }
    // DFS keeps its catalogue with the file nearest the end of the disc first.
    entries.sort((a, b) => b.startSector - a.startSector);
    writeCatalogue(result, { cycle: nextCycle(catalogue.cycle), files: entries });
    if (unformatted) {
        result[DfsSectorCountOffset] = (result[DfsSectorCountOffset] & ~TwoBits) | ((sectors >> 8) & TwoBits);
        result[DfsSectorCountOffset + 1] = sectors & 0xff;
    }
    return result;
}

/**
 * @param {string} title shortened to the 12 characters a catalogue holds
 * @param {number} sectors how many the side has
 * @returns {Uint8Array} a side formatted as DFS's *FORM leaves it
 */
export function blankDfsSide(title, sectors) {
    const side = new Uint8Array(sectors * DfsSectorSize);
    const padded = title.slice(0, DfsTitleLength).padEnd(DfsTitleLength, " ");
    for (let i = 0; i < DfsTitleLength; ++i) {
        const at = i < TitleFirstPart ? i : DfsSectorSize + i - TitleFirstPart;
        side[at] = padded.charCodeAt(i) & 0xff;
    }
    side[DfsSectorCountOffset] = (sectors >> 8) & TwoBits;
    side[DfsSectorCountOffset + 1] = sectors & 0xff;
    return side;
}
