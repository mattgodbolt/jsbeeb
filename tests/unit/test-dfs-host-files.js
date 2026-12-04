import { describe, expect, it } from "vitest";

import { dfsFilesFromHost, looksLikeBasic } from "../../src/dfs-host-files.js";

const bytes = (...values) => new Uint8Array(values);
const text = (value) => new TextEncoder().encode(value);
const host = (path, data = bytes(1, 2, 3)) => ({ path, data });
const described = (...hostFiles) => {
    const { files, problems } = dfsFilesFromHost(hostFiles);
    return {
        files: files.map(({ dir, name, load, exec, locked, how }) => ({ dir, name, load, exec, locked, how })),
        problems,
    };
};
const Basic = bytes(0x0d, 0x00, 0x0a, 0x05, 0xf1, 0x0d, 0xff);

describe("host files as DFS files", () => {
    it("takes the name, addresses and lock from a .inf beside the file, whatever case it is in", () => {
        expect(
            described(host("game/ELITE"), host("game/elite.INF", text("A.ELITE  FFFF1900 FFFF8023 00000003 L\n"))),
        ).toEqual({
            files: [
                {
                    dir: "A",
                    name: "ELITE",
                    load: 0xffff1900,
                    exec: 0xffff8023,
                    locked: true,
                    how: "from elite.INF",
                },
            ],
            problems: [],
        });
    });

    it("names a file from its host name when its .inf gives none DFS can hold", () => {
        expect(described(host("LOADER"), host("LOADER.inf", text("$.TOO-LONG-NAME 1900 8023"))).files).toMatchObject([
            { dir: "$", name: "LOADER", load: 0x1900 },
        ]);
    });

    it.each([
        ["ELITE", "$", "ELITE"],
        ["W.ELITE", "W", "ELITE"],
        ["a.b", "a", "b"],
        ["pro.bas", "$", "pro/bas"],
        ["program.bas", "$", "program"],
        ["MENU,ffb", "$", "MENU"],
        ["CODE,00001900-00008023", "$", "CODE"],
    ])("names %j as %s.%s", (path, dir, name) => {
        expect(described(host(path)).files).toMatchObject([{ dir, name }]);
    });

    it.each([
        ["CODE,ffff1900-0000801f", bytes(1), 0xffff1900, 0x801f, "from its name"],
        ["MENU,FFB", bytes(1), 0xffff1900, 0xffff8023, "BASIC, from its name"],
        ["MENU", Basic, 0xffff1900, 0xffff8023, "BASIC, by the look of it"],
        ["SPRITE,ff9", bytes(1), 0, 0, "no .inf, so load and exec are 0"],
        ["DATA", bytes(1, 2), 0, 0, "no .inf, so load and exec are 0"],
    ])("gives %s the addresses %s says", (path, data, load, exec, how) => {
        expect(described(host(path, data)).files).toEqual([
            { dir: "$", name: expect.any(String), load, exec, locked: false, how },
        ]);
    });

    it("leaves out what the host keeps for itself", () => {
        expect(
            described(
                host(".DS_Store"),
                host("__MACOSX/._ELITE"),
                host("game/desktop.ini"),
                host("Thumbs.db"),
                host("game/.hidden"),
                host("ELITE"),
            ).files,
        ).toMatchObject([{ name: "ELITE" }]);
    });

    it("says which files cannot be DFS files, and which .inf files describe nothing dropped", () => {
        expect(described(host("a long name.txt"), host("ORPHAN.inf", text("$.ORPHAN 0 0")))).toEqual({
            files: [],
            problems: [
                "a long name.txt: DFS names are at most 7 characters, and no shorter form of it fits either.",
                "ORPHAN.inf: the file it describes is not among those dropped.",
            ],
        });
    });

    it.each([
        [Basic, true],
        [bytes(0x0d, 0xff), true],
        [bytes(0x0d, 0x00, 0xff), false],
        [bytes(0x00, 0x0d, 0xff), false],
        [bytes(), false],
    ])("tells BASIC %j: %s", (data, isBasic) => {
        expect(looksLikeBasic(data)).toBe(isBasic);
    });
});
