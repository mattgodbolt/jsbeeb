import { describe, expect, it } from "vitest";
import * as fs from "node:fs";

import {
    addDfsFiles,
    blankDfsSide,
    dfsClashes,
    dfsNameProblem,
    DfsMaxFiles,
    readDfsCatalogue,
} from "../../src/dfs-catalogue.js";

const SectorSize = 256;
const SideSectors = 800;

const file = (name, length, extra = {}) => ({
    dir: "$",
    name,
    load: 0x1900,
    exec: 0x8023,
    locked: false,
    data: new Uint8Array(length).fill(name.charCodeAt(0)),
    ...extra,
});
const blank = () => blankDfsSide("TEST", SideSectors);
const names = (side) => readDfsCatalogue(side).files.map(({ dir, name }) => `${dir}.${name}`);
const contents = (side, entry) =>
    side.subarray(entry.startSector * SectorSize, entry.startSector * SectorSize + entry.length);

describe("DFS catalogue", () => {
    it("reads Elite's catalogue as Acornsoft wrote it", () => {
        const catalogue = readDfsCatalogue(new Uint8Array(fs.readFileSync("public/discs/elite.ssd")));
        expect(catalogue.title).toBe("Elite");
        expect(catalogue.sectors).toBe(800);
        expect(catalogue.bootOption).toBe(3);
        expect(catalogue.files).toHaveLength(26);
        expect(catalogue.files.at(-1)).toEqual({
            dir: "$",
            name: "!BOOT",
            load: 0x3ffff,
            exec: 0x3ffff,
            length: 0xe,
            locked: true,
            startSector: 2,
        });
    });

    it("reads back what it writes, keeping the low 18 bits of each address", () => {
        const side = addDfsFiles(blank(), [
            file("BIG", 0x12345, { load: 0xffff1900, exec: 0x23456, locked: true, dir: "W" }),
        ]);
        const [entry] = readDfsCatalogue(side).files;
        expect(entry).toEqual({
            dir: "W",
            name: "BIG",
            load: 0x31900,
            exec: 0x23456,
            length: 0x12345,
            locked: true,
            startSector: 2,
        });
        expect(contents(side, entry).every((byte) => byte === "B".charCodeAt(0))).toBe(true);
    });

    it("puts each file in the first gap that fits it, and lists the file nearest the end first", () => {
        let side = addDfsFiles(blank(), [file("A", 256), file("B", 512), file("C", 256)]);
        side = addDfsFiles(side, [file("B", 256)]);
        side = addDfsFiles(side, [file("D", 200), file("E", 300)]);
        const starts = Object.fromEntries(readDfsCatalogue(side).files.map((e) => [e.name, e.startSector]));
        expect(starts).toEqual({ A: 2, B: 3, D: 4, C: 5, E: 6 });
        expect(names(side)).toEqual(["$.E", "$.C", "$.D", "$.B", "$.A"]);
    });

    it("replaces a file whatever case its name is given in, and says which files a drop would replace", () => {
        const side = addDfsFiles(blank(), [file("ELITE", 10)]);
        const again = [file("elite", 20)];
        expect(dfsClashes(readDfsCatalogue(side), again).map(({ name }) => name)).toEqual(["ELITE"]);
        expect(readDfsCatalogue(addDfsFiles(side, again)).files).toMatchObject([{ name: "elite", length: 20 }]);
    });

    it("counts the cycle number up in BCD each time it writes", () => {
        let side = blank();
        side[0x104] = 0x09;
        side = addDfsFiles(side, [file("A", 1)]);
        expect(readDfsCatalogue(side).cycle).toBe(0x10);
        side[0x104] = 0x99;
        expect(readDfsCatalogue(addDfsFiles(side, [file("B", 1)])).cycle).toBe(0x00);
    });

    it("keeps the title and boot option", () => {
        const side = blank();
        side[0x106] |= 0x30;
        const written = readDfsCatalogue(addDfsFiles(side, [file("A", 1)]));
        expect(written).toMatchObject({ title: "TEST", bootOption: 3, sectors: SideSectors });
    });

    it("gives a catalogue that claims no sectors and holds no files the whole side, as an unformatted disc", () => {
        const side = addDfsFiles(new Uint8Array(400 * SectorSize), [file("A", 1)]);
        expect(readDfsCatalogue(side).sectors).toBe(400);
    });

    it.each([
        ["more files than a catalogue holds", () => [blank(), Array.from({ length: 32 }, (_, i) => file(`F${i}`, 1))]],
        ["a file bigger than the room left", () => [blankDfsSide("T", 10), [file("A", 9 * SectorSize)]]],
        ["room left only in pieces", () => [splitFreeSpace(), [file("C", 4 * SectorSize)]]],
        ["a name DFS cannot hold", () => [blank(), [file("TOOLONG1", 1)]]],
        ["the same name twice", () => [blank(), [file("A", 1), file("a", 1)]]],
        ["a locked file to replace", () => [addDfsFiles(blank(), [file("A", 1, { locked: true })]), [file("A", 1)]]],
        ["no catalogue", () => [new Uint8Array(512).fill(0xe5), [file("A", 1)]]],
        ["a Watford DFS disc's second catalogue", () => [watfordSide(), [file("A", 1)]]],
    ])("refuses %s, saying why", (_, given) => {
        const [side, files] = given();
        const before = new Uint8Array(side);
        expect(() => addDfsFiles(side, files)).toThrow(/./);
        expect(side).toEqual(before);
    });

    it("says how many files there is room for", () => {
        const side = addDfsFiles(
            blank(),
            Array.from({ length: DfsMaxFiles - 1 }, (_, i) => file(`F${i}`, 1)),
        );
        expect(() => addDfsFiles(side, [file("X", 1), file("Y", 1)])).toThrow(
            "A DFS catalogue holds 31 files; there is room for 1 more, not 2.",
        );
    });

    it.each([
        ["ELITE", ""],
        ["", "it is empty"],
        ["ABCDEFGH", "DFS names are at most 7 characters"],
        ["A B", 'DFS names cannot hold " "'],
        ["A.B", 'DFS names cannot hold "."'],
        ["A/B", ""],
    ])("says what is wrong with %j as a name", (name, problem) => {
        expect(dfsNameProblem(name)).toBe(problem);
    });
});

function watfordSide() {
    const side = blank();
    side.fill(0xaa, 2 * SectorSize, 2 * SectorSize + 8);
    return side;
}

/** Five sectors free, in gaps of two and three. */
function splitFreeSpace() {
    const side = addDfsFiles(blankDfsSide("T", 10), [file("A", 256), file("B", 3 * SectorSize), file("Z", 256)]);
    return addDfsFiles(side, [file("B", 256)]);
}
