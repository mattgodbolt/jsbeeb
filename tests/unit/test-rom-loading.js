import { afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { findModel, TEST_6502 } from "../../src/models.js";
import { machineSpec, nullIo } from "../../src/machine-spec.js";
import { fake6502 } from "../../src/fake6502.js";
import * as loader from "../../src/loader.js";
import { MemoryStore } from "../helpers/vdfs.js";

const romTitle = (cpu, bank) => String.fromCharCode(...cpu.romBank(bank).subarray(9, 12));

// TEST_6502 has eight sideways RAM banks, leaving eight for extra ROMs.
const NumFreeRomBanks = 8;

describe("Cpu6502 extra ROM loading", () => {
    it("loads extra ROMs into every free sideways bank", async () => {
        const cpu = fake6502(TEST_6502);
        await cpu.loadOs("os.rom", ...Array(NumFreeRomBanks).fill("BASIC.ROM"));
    });

    it("throws when extra ROMs exceed the free sideways banks", async () => {
        const cpu = fake6502(TEST_6502);
        await expect(cpu.loadOs("os.rom", ...Array(NumFreeRomBanks + 1).fill("BASIC.ROM"))).rejects.toThrow(
            "Too many extra ROMs",
        );
    });

    describe("on the stock BBC B", () => {
        const stock = findModel("B-stock");
        const loadStock = async (extraRoms, spec) => {
            const cpu = new stock.Cpu(stock, { ...nullIo(), config: machineSpec({ ...spec, extraRoms }) });
            await cpu.loadOs(...stock.os);
            return cpu;
        };

        it("puts BASIC in IC52 and the DFS in IC88, and extra ROMs in the two AUX sockets", async () => {
            const cpu = await loadStock(["ample.rom", "ats-3.0.rom"]);
            expect([12, 13, 14, 15].map((bank) => romTitle(cpu, bank))).toEqual(["BAS", "DFS", "ATS", "AMP"]);
        });

        const pagedTitle = (cpu) =>
            String.fromCharCode(...[9, 10, 11, 12, 13].map((offset) => cpu.readmem(0x8000 + offset)));

        it("powers on with IC52, BASIC, at &8000", async () => {
            const cpu = await loadStock([]);
            cpu.reset(true);
            expect(pagedTitle(cpu)).toBe("BASIC");
        });

        it("keeps BASIC paged when a program writes the Master's ACCCON value to &FE34", async () => {
            const cpu = await loadStock([]);
            cpu.writemem(0xfe34, 0x18);
            expect(pagedTitle(cpu)).toBe("BASIC");
        });

        it("refuses an OS image with more sideways ROMs after it than it has sockets", async () => {
            const cpu = new stock.Cpu(stock, { ...nullIo(), config: machineSpec() });
            await expect(cpu.loadOs("master/mos3.20")).rejects.toThrow(
                `roms/master/mos3.20 holds 7 sideways ROMs after its OS, more than the ${stock.name}'s 4 ROM sockets`,
            );
        });

        it("throws, starting no load, rather than load a ROM no ROMSEL value reaches", async () => {
            await expect(loadStock(["missing.rom", "ats-3.0.rom", "ample.rom"])).rejects.toThrow("Too many extra ROMs");
        });

        it("puts a named ROM in an AUX socket, a fitting's in the other and an extra ROM nowhere", async () => {
            const spec = { hasTeletextAdaptor: true, bankRoms: [{ bank: 14, rom: "ample.rom" }] };
            const cpu = await loadStock([], spec);
            expect([14, 15].map((bank) => romTitle(cpu, bank))).toEqual(["AMP", "ATS"]);
            await expect(loadStock(["ample.rom"], spec)).rejects.toThrow("Too many extra ROMs");
        });

        it.each([
            [8, "has 4 ROM sockets, banks 12 to 15"],
            [12, "which already holds BASIC.ROM"],
        ])("refuses to name bank %i", async (bank, reason) => {
            await expect(loadStock([], { bankRoms: [{ bank, rom: "ample.rom" }] })).rejects.toThrow(reason);
        });
    });
});

describe("Cpu6502 ROM loading into a named bank", () => {
    afterEach(() => vi.restoreAllMocks());

    const load = async (modelName, spec) => {
        const model = findModel(modelName);
        const cpu = fake6502(model, spec);
        await cpu.loadOs(...model.os);
        return cpu;
    };
    const pagedByteAfterWrite = (cpu, bank) => {
        cpu.romSelect(bank);
        cpu.writemem(0x8000, cpu.readmem(0x8000) ^ 0xff);
        return cpu.readmem(0x8000);
    };

    it("loads it there, and the extra ROMs into the highest banks left after it and the fittings' ROMs", async () => {
        const cpu = await load("B-DFS1.2", {
            hasTeletextAdaptor: true,
            bankRoms: [{ bank: 12, rom: "ample.rom" }],
            extraRoms: ["ample.rom"],
        });
        expect([13, 12, 11].map((bank) => romTitle(cpu, bank))).toEqual(["ATS", "AMP", "AMP"]);
    });

    it("fits the caller's copy of a fitting's ROM in the fitting's bank, and no copy for a bank they name", async () => {
        const cpu = await load("Master", {
            econet: true,
            hasMusic5000: true,
            hasTeletextAdaptor: true,
            extraRoms: ["master/anfs-4.25.rom"],
            bankRoms: [{ bank: 1, rom: "ats-3.0.rom" }],
        });
        expect([8, 3, 2, 1, 0].map((bank) => romTitle(cpu, bank))).toEqual(["Aco", "AMP", "\0\0\0", "ATS", "\0\0\0"]);
    });

    it("keeps a ROM in a sideways RAM bank writable, and one in a ROM bank not", async () => {
        const cpu = await load("Master", {
            bankRoms: [
                { bank: 7, rom: "ample.rom" },
                { bank: 8, rom: "ats-3.0.rom" },
            ],
        });
        expect([7, 8].map((bank) => romTitle(cpu, bank))).toEqual(["AMP", "ATS"]);
        const [ramByte, romByte] = [cpu.romBank(7)[0], cpu.romBank(8)[0]];
        expect(pagedByteAfterWrite(cpu, 7)).toBe(ramByte ^ 0xff);
        expect(pagedByteAfterWrite(cpu, 8)).toBe(romByte);
    });

    it.each([
        ["B-DFS1.2", 15, "BASIC.ROM"],
        ["Master", 12, "a ROM from roms/master/mos3.20"],
    ])("refuses a bank the %s fills already", async (modelName, bank, holder) => {
        await expect(load(modelName, { bankRoms: [{ bank, rom: "ample.rom" }] })).rejects.toThrow(
            `Can't load ample.rom into ROM bank ${bank}, which already holds ${holder}`,
        );
    });

    it.each([
        ["Master", "Econet's ANFS", 8, 3, { econet: true }, "Aco"],
        ["Master", "VDFS", 8, 3, { vdfsStore: new MemoryStore() }, "VDF"],
        ["B-stock", "the teletext adaptor's ATS", 15, 14, { hasTeletextAdaptor: true }, "ATS"],
    ])("on the %s, fits %s around named bank %i, in bank %i", async (modelName, _, named, next, spec, title) => {
        const cpu = await load(modelName, { ...spec, bankRoms: [{ bank: named, rom: "ample.rom" }] });
        expect([named, next].map((bank) => romTitle(cpu, bank))).toEqual(["AMP", title]);
    });

    it.each([
        [
            "after the named banks",
            { hasTeletextAdaptor: true, bankRoms: [14, 15].map((bank) => ({ bank, rom: "missing.rom" })) },
            "ats-3.0.rom",
        ],
        [
            "after the other fittings",
            { hasMusic5000: true, hasTeletextAdaptor: true, vdfsStore: new MemoryStore() },
            "vdfs.rom",
        ],
    ])("refuses a fitting's ROM no bank is left for %s, naming it", async (_, spec, rom) => {
        await expect(load("B-stock", spec)).rejects.toThrow(`No free sideways ROM bank for ${rom}, a fitting's ROM`);
    });

    it("refuses bank 16, which no ROMSEL value names", async () => {
        await expect(load("B-DFS1.2", { bankRoms: [{ bank: 16, rom: "ample.rom" }] })).rejects.toThrow(
            "ROM bank 16: the BBC B with 8271 (DFS 1.2) has 16 ROM sockets, banks 0 to 15",
        );
    });

    it("refuses a bank named twice", async () => {
        const bankRoms = [
            { bank: 7, rom: "missing.rom" },
            { bank: 7, rom: "ats-3.0.rom" },
        ];
        await expect(load("B-DFS1.2", { bankRoms })).rejects.toThrow(
            "Can't load ats-3.0.rom into ROM bank 7, which already holds missing.rom",
        );
    });

    it("refuses a ROM longer than its bank, leaving the next bank as it was", async () => {
        vi.spyOn(loader, "loadData").mockResolvedValue(new Uint8Array(16384 + 3616).fill(0xea));
        const cpu = fake6502(TEST_6502);
        await expect(cpu.loadRom("long13.rom", cpu.romOffset + 13 * 16384)).rejects.toThrow(
            new Error("Broken ROM file roms/long13.rom (length=20000)"),
        );
        expect(cpu.romBank(14).every((byte) => byte === 0)).toBe(true);
    });

    it.each([4096, 8192])("repeats a %i-byte ROM through its 16K bank", async (length) => {
        const image = Uint8Array.from({ length }, (_, i) => (i & 0xff) ^ (i >> 8));
        vi.spyOn(loader, "loadData").mockResolvedValue(image);
        const cpu = fake6502(TEST_6502);
        await cpu.loadRom("small.rom", cpu.romOffset + 4 * 16384);
        for (let start = 0; start < 16384; start += length)
            expect(cpu.romBank(4).subarray(start, start + length)).toEqual(image);
    });

    it("keeps a ROM of zeros from reading as an empty socket, and in a Master restored from a snapshot of it", async () => {
        const loadData = loader.loadData;
        vi.spyOn(loader, "loadData").mockImplementation(async (name, ...rest) =>
            name.endsWith("zero.rom") ? new Uint8Array(16384) : loadData(name, ...rest),
        );
        const fitted = await load("Master", { bankRoms: [{ bank: 8, rom: "zero.rom" }] });
        const restored = await load("Master");
        restored.restoreState(fitted.snapshotState({ includeRoms: true }));
        const readsEmpty = (cpu, bank) => {
            cpu.romSelect(bank);
            return cpu.readsEmptySocket(0x80);
        };
        expect([fitted, restored].flatMap((cpu) => [8, 0].map((bank) => readsEmpty(cpu, bank)))).toEqual([
            false,
            true,
            false,
            true,
        ]);
    });

    it("refuses on the Atom, which has no sideways banks", async () => {
        await expect(load("Atom", { bankRoms: [{ bank: 7, rom: "ample.rom" }] })).rejects.toThrow(
            "The Atom has no sideways ROM banks",
        );
    });

    it("fetches a github: reference from the repo's raw file", async () => {
        const image = new Uint8Array(readFileSync("public/roms/ample.rom"));
        const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(image));
        const cpu = await load("Master", { bankRoms: [{ bank: 7, rom: "github:mattgodbolt/xmos/original.rom" }] });
        expect(fetch).toHaveBeenCalledWith("https://raw.githubusercontent.com/mattgodbolt/xmos/HEAD/original.rom");
        expect(cpu.romBank(7)).toEqual(image);
    });
});

describe("Cpu6502 broken ROM files", () => {
    afterEach(() => vi.restoreAllMocks());

    const htmlPage = new TextEncoder().encode("\n<!doctype html><html><body>Not found</body></html>");
    const atom = () => fake6502(findModel("Atom"));

    const wrongSizeRejected = [
        ["tube", "tube ROM", "roms/tube/6502Tube.rom", () => fake6502(TEST_6502, { tube: true }).tube.loadOs()],
        ["BBC OS", "OS ROM", "roms/os.rom", () => fake6502(TEST_6502).loadOs("os.rom")],
        ["Atom OS", "Atom ROM", "roms/atom/Atom.rom", () => atom().loadOs("atom/Atom.rom")],
        ["Atom extra", "ROM", "roms/extra.rom", () => atom().loadRom("extra.rom", 0)],
    ];
    const sidewaysRom = ["BBC sideways", "ROM", "roms/extra.rom", () => fake6502(TEST_6502).loadRom("extra.rom", 0)];

    it.each(wrongSizeRejected)("names a wrong-size %s ROM and where it came from", async (_, kind, source, load) => {
        vi.spyOn(loader, "loadData").mockResolvedValue(new Uint8Array(24));
        await expect(load()).rejects.toThrow(new Error(`Broken ${kind} file ${source} (length=24)`));
    });

    it.each([...wrongSizeRejected, sidewaysRom])(
        "names a %s ROM that looks like a web page and where it came from",
        async (_, kind, source, load) => {
            vi.spyOn(loader, "loadData").mockResolvedValue(htmlPage);
            await expect(load()).rejects.toThrow(
                `Broken ${kind} file ${source} (length=${htmlPage.length}), which looks like an HTML page rather than a ROM`,
            );
        },
    );
});
