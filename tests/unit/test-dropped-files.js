import { describe, expect, it } from "vitest";

import { readDrop, routeDrop } from "../../src/web/dropped-files.js";
import { createZipBlob } from "../../src/archive.js";

const file = (name, bytes = [1, 2, 3]) => new File([new Uint8Array(bytes)], name);
const top = (name, bytes) => ({ path: name, file: file(name, bytes) });
const zipOf = async (name, entries) =>
    top(name, new Uint8Array(await createZipBlob(entries.map(([n, d]) => ({ name: n, data: d }))).arrayBuffer()));
const pathsOf = (route) => route.hostFiles.map(({ path }) => path);
const isSnapshotName = (name) => /\.(json|snp)$/i.test(name);
const route = (dropped) => routeDrop(dropped, isSnapshotName);

/** A folder as a browser's file system entries give it, its reader handing out entries two at a time. */
function folder(name, children) {
    return {
        name,
        isFile: false,
        createReader() {
            let at = 0;
            return {
                readEntries(resolve) {
                    resolve(children.slice(at, (at += 2)));
                },
            };
        },
    };
}
const fileEntry = (name) => ({ name, isFile: true, file: (resolve) => resolve(file(name)) });

describe("what a drop carries", () => {
    it("reads the files out of dropped folders at every depth, and files that have no entry", async () => {
        const game = folder("game", [fileEntry("ELITE"), fileEntry("ELITE.inf"), folder("more", [fileEntry("A")])]);
        const virtual = file("C");
        const transfer = {
            items: [
                { kind: "file", webkitGetAsEntry: () => game },
                { kind: "file", webkitGetAsEntry: () => fileEntry("B") },
                { kind: "file", webkitGetAsEntry: () => null, getAsFile: () => virtual },
                { kind: "string", webkitGetAsEntry: () => null, getAsFile: () => null },
            ],
        };
        const dropped = await readDrop(transfer);
        expect(dropped.map(({ path }) => path)).toEqual(["game/ELITE", "game/ELITE.inf", "game/more/A", "B", "C"]);
        expect(dropped[0].file).toBeInstanceOf(File);
    });

    it("takes the files a drop lists where it gives no entries", async () => {
        const dropped = await readDrop({ files: [file("ELITE")] });
        expect(dropped.map(({ path }) => path)).toEqual(["ELITE"]);
    });
});

describe("where a drop goes", () => {
    it.each(["game.ssd", "game.DSD", "game.ads", "game.hfe", "tape.uef", "state.json", "state.snp"])(
        "opens %s dropped on its own as itself",
        async (name) => {
            const dropped = top(name);
            expect(await route([dropped])).toEqual({ media: dropped.file });
        },
    );

    it("opens a zip holding an image as itself", async () => {
        const zip = await zipOf("game.zip", [
            ["game.ssd", new Uint8Array(10)],
            ["README", new Uint8Array(1)],
        ]);
        expect(await route([zip])).toEqual({ media: zip.file });
    });

    it("takes the files out of a zip that holds no image, leaving its folders behind", async () => {
        const zip = await zipOf("files.zip", [
            ["ELITE", new Uint8Array([7])],
            ["sub/", new Uint8Array()],
            ["sub/ELITE.inf", new Uint8Array([8])],
        ]);
        const routed = await route([zip]);
        expect(pathsOf(routed)).toEqual(["ELITE", "sub/ELITE.inf"]);
        expect([...routed.hostFiles[0].data]).toEqual([7]);
    });

    it("takes a save state's name for an ordinary file anywhere but dropped on its own", async () => {
        const zip = await zipOf("files.zip", [
            ["ELITE", new Uint8Array([7])],
            ["notes.json", new Uint8Array([1])],
        ]);
        expect(pathsOf(await route([zip]))).toEqual(["ELITE", "notes.json"]);
        expect(pathsOf(await route([top("ELITE"), top("notes.json")]))).toEqual(["ELITE", "notes.json"]);
    });

    it("puts anything else on a disc, read into bytes", async () => {
        expect(await route([top("ELITE", [9, 8])])).toEqual({
            hostFiles: [{ path: "ELITE", data: new Uint8Array([9, 8]) }],
        });
    });

    it("refuses an image dropped with other files, or found in a folder", async () => {
        await expect(route([top("ELITE"), top("game.ssd")])).rejects.toThrow("game.ssd is an image or archive");
        await expect(route([{ path: "game/game.ssd", file: file("game.ssd") }])).rejects.toThrow(
            "game/game.ssd is an image or archive",
        );
    });
});
