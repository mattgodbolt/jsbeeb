import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FsStore } from "../../src/vdfs-fs-store.js";

const written = (data = [1], extra = {}) => ({
    data: Uint8Array.from(data),
    load: 0,
    exec: 0,
    locked: false,
    ...extra,
});

const TempFolderIsCaseSensitive = await (async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vdfs-case-"));
    try {
        await fs.mkdir(path.join(dir, "a"));
        await fs.mkdir(path.join(dir, "A"));
        return true;
    } catch (error) {
        if (error.code === "EEXIST") return false;
        throw error;
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
})();

describe("VDFS folder store", () => {
    let outside;
    let root;
    let store;

    beforeEach(async () => {
        outside = await fs.mkdtemp(path.join(os.tmpdir(), "vdfs-store-"));
        root = path.join(outside, "volume");
        await fs.mkdir(root);
        store = new FsStore(root);
    });

    afterEach(() => fs.rm(outside, { recursive: true, force: true }));

    describe("the folder", () => {
        it("is checked to be there", async () => {
            await expect(store.check()).resolves.toBeUndefined();
            await expect(new FsStore(path.join(outside, "nowhere")).check()).rejects.toThrow();
            await fs.writeFile(path.join(outside, "file"), "x");
            await expect(new FsStore(path.join(outside, "file")).check()).rejects.toThrow("not a folder");
        });
    });

    describe("finding", () => {
        it("says what is there, with the addresses and lock its .inf file gives", async () => {
            await fs.writeFile(path.join(root, "MENU"), "data");
            await fs.writeFile(path.join(root, "MENU.inf"), "$.MENU 1900 8023 4 L");
            await fs.mkdir(path.join(root, "GAMES"));
            expect(await store.find([], "MENU")).toEqual({
                name: "MENU",
                isDirectory: false,
                size: 4,
                load: 0x1900,
                exec: 0x8023,
                locked: true,
            });
            expect(await store.find([], "GAMES")).toMatchObject({ name: "GAMES", isDirectory: true });
        });

        it("matches the name whatever the case, and gives it as the folder spells it", async () => {
            await fs.writeFile(path.join(root, "Menu"), "x");
            expect((await store.find([], "MENU")).name).toBe("Menu");
            expect((await store.find([], "menu")).name).toBe("Menu");
        });

        it("looks in a directory, and gives nothing for what is not there, or for a directory that is not", async () => {
            await fs.mkdir(path.join(root, "GAMES"));
            await fs.writeFile(path.join(root, "GAMES", "ELITE"), "x");
            expect(await store.find(["GAMES"], "ELITE")).toMatchObject({ name: "ELITE" });
            expect(await store.find(["GAMES"], "NOPE")).toBeNull();
            expect(await store.find(["NOWHERE"], "ELITE")).toBeNull();
            expect(await store.find(["GAMES", "ELITE"], "X")).toBeNull();
        });

        it("shows a dot in a host name as a slash", async () => {
            await fs.writeFile(path.join(root, "prog.bas"), "x");
            expect(await store.find([], "prog/bas")).toMatchObject({ name: "prog/bas" });
        });

        it("does not show a .inf file as a file, whatever the case of its suffix", async () => {
            await fs.writeFile(path.join(root, "A"), "x");
            await fs.writeFile(path.join(root, "A.INF"), "$.A 1900 1900");
            expect(await store.find([], "A/INF")).toBeNull();
            expect((await store.list([])).entries.map((entry) => entry.name)).toEqual(["A"]);
        });

        it("does not follow a symbolic link out of the folder, or read a .inf file that is one", async () => {
            await fs.writeFile(path.join(outside, "secret"), "$.B FFFF FFFF");
            await fs.symlink(path.join(outside, "secret"), path.join(root, "LINK"));
            await fs.symlink(outside, path.join(root, "DIRLINK"));
            await fs.writeFile(path.join(root, "B"), "x");
            await fs.symlink(path.join(outside, "secret"), path.join(root, "B.inf"));
            expect(await store.find([], "LINK")).toBeNull();
            expect(await store.find([], "DIRLINK")).toBeNull();
            expect((await store.find([], "B")).load).toBe(0);
        });
    });

    describe("listing", () => {
        it("gives every file and directory, with what is known of each, and nothing for a directory that is not there", async () => {
            await fs.writeFile(path.join(root, "B"), "xy");
            await fs.writeFile(path.join(root, "A"), "x");
            await fs.mkdir(path.join(root, "C"));
            const { entries, skipped } = await store.list([]);
            expect(entries.map(({ name, isDirectory, size }) => [name, isDirectory, size])).toEqual([
                ["A", false, 1],
                ["B", false, 2],
                ["C", true, 0],
            ]);
            expect(skipped).toEqual([]);
            expect(await store.list(["NOWHERE"])).toBeNull();
        });

        it("names what the 6502 could not, so that it can be told", async () => {
            await fs.writeFile(path.join(root, "WAY-TOO-LONG-A-NAME"), "x");
            await fs.writeFile(path.join(root, "a#b"), "x");
            await fs.writeFile(path.join(root, "my game"), "x");
            await fs.writeFile(path.join(root, "OK"), "x");
            const { entries, skipped } = await store.list([]);
            expect(entries.map((entry) => entry.name)).toEqual(["OK"]);
            expect(skipped.sort()).toEqual(["WAY-TOO-LONG-A-NAME", "a#b", "my game"]);
        });
    });

    describe("reading", () => {
        it("gives a file's bytes, and will not read through a symbolic link", async () => {
            await fs.writeFile(path.join(root, "F"), Uint8Array.of(1, 2, 3));
            expect([...(await store.read(["F"]))]).toEqual([1, 2, 3]);
            await fs.writeFile(path.join(outside, "secret"), "s");
            await fs.symlink(path.join(outside, "secret"), path.join(root, "LINK"));
            await expect(store.read(["LINK"])).rejects.toThrow(/symbolic link/);
        });
    });

    describe("writing", () => {
        it("writes a file with a .inf file beside it when it has addresses, and none when it has not", async () => {
            await store.writeFile(["GAME"], written([1, 2], { load: 0x1900, exec: 0x1900 }));
            await store.writeFile(["PLAIN"], written([3]));
            expect([...(await fs.readFile(path.join(root, "GAME")))]).toEqual([1, 2]);
            expect(await fs.readFile(path.join(root, "GAME.inf"), "utf8")).toBe("$.GAME  00001900 00001900 00000002\n");
            expect((await fs.readdir(root)).sort()).toEqual(["GAME", "GAME.inf", "PLAIN"]);
        });

        it("drops a .inf file that has become unneeded", async () => {
            await store.writeFile(["F"], written([1], { load: 5 }));
            await store.writeFile(["F"], written([1]));
            expect(await fs.readdir(root)).toEqual(["F"]);
        });

        it("changes a file's addresses or lock and leaves what it holds, and the rest of what its .inf file said", async () => {
            await store.writeFile(["F"], written([1, 2], { load: 0x1900, exec: 0x1901 }));
            await store.setInfo(["F"], { locked: true });
            expect(await store.find([], "F")).toMatchObject({ size: 2, load: 0x1900, exec: 0x1901, locked: true });
            await store.setInfo(["F"], { exec: 0x2000 });
            expect(await store.find([], "F")).toMatchObject({ load: 0x1900, exec: 0x2000, locked: true });
            expect([...(await fs.readFile(path.join(root, "F")))]).toEqual([1, 2]);
            await store.setInfo(["F"], { load: 0, exec: 0, locked: false });
            expect(await fs.readdir(root)).toEqual(["F"]);
        });

        it("makes directories, puts files in them, and removes them again", async () => {
            await store.makeDirectory(["GAMES"]);
            await store.writeFile(["GAMES", "ELITE"], written());
            expect(await fs.readdir(path.join(root, "GAMES"))).toEqual(["ELITE"]);
            await store.remove(["GAMES", "ELITE"]);
            await store.remove(["GAMES"]);
            expect(await fs.readdir(root)).toEqual([]);
        });

        it("removes a file's .inf file with it", async () => {
            await store.writeFile(["F"], written([1], { load: 5 }));
            await store.remove(["F"]);
            expect(await fs.readdir(root)).toEqual([]);
        });

        it("writes a name with a slash in it as a dot", async () => {
            await store.writeFile(["prog/bas"], written());
            expect(await fs.readdir(root)).toEqual(["prog.bas"]);
        });

        it("replaces a file saved under another case of its name, on a host that tells them apart", async () => {
            await store.writeFile(["ABC"], written([1], { load: 5 }));
            await store.writeFile(["abc"], written([2], { load: 5 }));
            expect((await fs.readdir(root)).sort()).toEqual(["abc", "abc.inf"]);
            expect([...(await fs.readFile(path.join(root, "abc")))]).toEqual([2]);
        });
    });

    describe("a directory spelled in another case than the BBC spelled it", () => {
        it("is the one that is meant, whatever the case a path gives it", async () => {
            await store.makeDirectory(["Games"]);
            await store.writeFile(["Games", "ELITE"], written([1, 2]));
            await store.writeFile(["games", "Zalaga"], written([3]));
            expect((await fs.readdir(root)).sort()).toEqual(["Games"]);
            expect((await fs.readdir(path.join(root, "Games"))).sort()).toEqual(["ELITE", "Zalaga"]);
            expect((await store.find(["GAMES"], "elite")).size).toBe(2);
            expect([...(await store.read(["gAmEs", "ZALAGA"]))]).toEqual([3]);
            expect((await store.list(["games"])).entries).toHaveLength(2);
        });

        it("is where a directory is made, removed and given information to, and where a deeper path goes", async () => {
            await store.makeDirectory(["Games"]);
            await store.makeDirectory(["GAMES", "Sub"]);
            await store.writeFile(["games", "sub", "X"], written([1]));
            await store.setInfo(["GAMES", "SUB", "x"], { load: 0x1900 });
            expect((await fs.readdir(root)).sort()).toEqual(["Games"]);
            expect((await fs.readdir(path.join(root, "Games", "Sub"))).sort()).toEqual(["X", "X.inf"]);
            await store.remove(["games", "sub", "x"]);
            await store.remove(["GAMES", "SUB"]);
            expect(await fs.readdir(path.join(root, "Games"))).toEqual([]);
        });

        it.skipIf(!TempFolderIsCaseSensitive)(
            "is the one that has the exact spelling, when the host has two that differ by case",
            async () => {
                await fs.mkdir(path.join(root, "abc"));
                await fs.mkdir(path.join(root, "ABC"));
                await store.writeFile(["ABC", "F"], written([1]));
                await store.writeFile(["abc", "G"], written([2]));
                expect(await fs.readdir(path.join(root, "ABC"))).toEqual(["F"]);
                expect(await fs.readdir(path.join(root, "abc"))).toEqual(["G"]);
            },
        );

        it("is never found by a name that is a .inf file's", async () => {
            await fs.mkdir(path.join(root, "x"));
            await fs.writeFile(path.join(root, "x.INF"), "$.x 1 1 1");
            await store.writeFile(["X", "F"], written());
            expect(await fs.readdir(path.join(root, "x"))).toEqual(["F"]);
        });

        it("is left alone when a file is saved under its name in another case, and the save is refused", async () => {
            await fs.mkdir(path.join(root, "ABC"));
            await expect(store.writeFile(["abc"], written())).rejects.toThrow("ABC is a directory");
            expect(await fs.readdir(root)).toEqual(["ABC"]);
        });

        it.skipIf(!TempFolderIsCaseSensitive)(
            "is left alone, and so is every file, when a save finds a directory among the names it would replace",
            async () => {
                await fs.mkdir(path.join(root, "Abc"));
                await fs.writeFile(path.join(root, "ABC"), "x");
                await expect(store.writeFile(["abc"], written())).rejects.toThrow("Abc is a directory");
                expect((await fs.readdir(root)).sort()).toEqual(["ABC", "Abc"]);
            },
        );

        it("is not a file to give information to", async () => {
            await fs.mkdir(path.join(root, "DIR"));
            await expect(store.setInfo(["DIR"], { locked: true })).rejects.toThrow("DIR is not a file");
            expect(await fs.readdir(root)).toEqual(["DIR"]);
        });
    });

    describe("writing only what the BBC could have made", () => {
        it.each([
            ["a name that would be a .inf file", () => store.writeFile(["a/inf"], written())],
            ["a name that is too long", () => store.writeFile(["ELEVENCHARS"], written())],
            ["a directory with such a name", () => store.makeDirectory(["a/inf"])],
            ["information for one", () => store.setInfo(["a/inf"], { locked: true })],
            ["the removal of one", () => store.remove(["a/inf"])],
            ["the removal of the root", () => store.remove([])],
            ["a write to the root", () => store.writeFile([], written())],
        ])("refuses %s", async (_, attempt) => {
            await fs.writeFile(path.join(root, "a"), "x");
            await fs.writeFile(path.join(root, "a.inf"), "$.a 1900 1900");
            await expect(attempt()).rejects.toThrow(/not a name VDFS can write/);
            expect((await fs.readdir(root)).sort()).toEqual(["a", "a.inf"]);
        });

        it("says that a file is not there, and not where on the disc it was looked for, when asked to change one that is not", async () => {
            const error = await store.setInfo(["GONE"], { locked: true }).catch((caught) => caught);
            expect(error.message).toBe("GONE is not there");
        });
    });

    describe("staying in the folder", () => {
        it.each([["/"], ["//"]])("will not write to %j, which is a dot or two as a host name", async (name) => {
            await expect(store.writeFile([name], written())).rejects.toThrow();
            expect(await fs.readdir(outside)).toEqual(["volume"]);
        });

        it("will not write through a symbolic link, to a file, a directory, or a .inf file", async () => {
            const target = path.join(outside, "target");
            await fs.writeFile(target, "keep");
            await fs.symlink(target, path.join(root, "LINK"));
            await fs.symlink(target, path.join(root, "GAME.inf"));
            await fs.mkdir(path.join(outside, "elsewhere"));
            await fs.symlink(path.join(outside, "elsewhere"), path.join(root, "DIR"));
            await expect(store.writeFile(["LINK"], written())).rejects.toThrow(/symbolic link/);
            await expect(store.writeFile(["GAME"], written([1], { load: 0x1900 }))).rejects.toThrow(/symbolic link/);
            await expect(store.writeFile(["DIR", "F"], written())).rejects.toThrow(/outside/);
            await expect(store.setInfo(["GAME"], { locked: true })).rejects.toThrow();
            expect(await fs.readFile(target, "utf8")).toBe("keep");
            expect(await fs.readdir(path.join(outside, "elsewhere"))).toEqual([]);
        });
    });
});
