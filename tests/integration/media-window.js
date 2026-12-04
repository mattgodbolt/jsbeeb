// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MediaLoader } from "../../src/web/media-loader.js";
import { SnapshotUI } from "../../src/web/snapshot-ui.js";
import { MachineOperations } from "../../src/web/machine-operations.js";
import { snapshotFromJSON, snapshotToJSON } from "../../src/snapshot.js";
import { MediaWindow } from "../../src/web/media-window.js";
import { SlotChangedEvent, SlotInstalledEvent } from "../../src/web/media-slots.js";
import { PanelArrangement } from "../../src/web/floating-panel.js";
import { MachineSwitch } from "../../src/web/machine-switch.js";
import { Drives } from "../../src/web/drives.js";
import { RecentMedia, describeRef } from "../../src/web/media-catalogue.js";
import { followMedia } from "../../src/web/media-reports.js";
import { notify, reportLoadFailure } from "../../src/web/reporting.js";
import { DriveTracks } from "../../src/url-params.js";
import { TestMachine } from "../../src/test-machine.js";
import { domFromIndexHtml, fakeUrlState, teardownDom } from "../unit/helpers.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { RepoRoot } from "./helpers.js";
import { bootedSession } from "../helpers/machine-session.js";
import { Video } from "../../src/video.js";
import { SoundChip } from "../../src/soundchip.js";
import { FbHeight, FbWidth } from "../helpers/frame-capturing-video.js";
import { DfsDropAnswer } from "../../src/web/dfs-drop.js";

describe("the media window against a real machine", () => {
    beforeEach(() => {
        domFromIndexHtml(
            "header-bar",
            "econetfs",
            "paste-text",
            "leds",
            "drop-zone",
            "media-panel",
            "drive-bay-template",
            "save-state",
            "load-state",
        );
        document.querySelector(".media-header").setPointerCapture = () => {};
        vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
    });

    const disposers = [];
    afterEach(async () => {
        for (const dispose of disposers.splice(0)) dispose();
        await teardownDom();
    });

    const setUp = async ({
        search = "",
        driveTracks = [DriveTracks.auto, DriveTracks.auto],
        modals = { choose: async () => null, confirm: async () => false },
        machineOptions,
    } = {}) => {
        const machine = new TestMachine(undefined, machineOptions);
        await machine.initialise();
        const urlState = fakeUrlState(search);
        const drives = new Drives({
            fdc: machine.processor.fdc,
            hasDiscDrives: machine.model.hasDiscDrives,
            driveTracks,
            onNotice: notify,
        });
        const media = new MediaLoader({
            processor: machine.processor,
            model: machine.model,
            drives,
            onNotice: notify,
            onLoadFailure: reportLoadFailure,
        });
        followMedia(media, urlState);
        const recent = new RecentMedia(() => window.localStorage);
        media.slots.addEventListener(SlotInstalledEvent.type, recent.noteInstall);
        const mediaWindow = new MediaWindow({
            media,
            drives,
            processor: machine.processor,
            model: machine.model,
            loop: new EventTarget(),
            visualiser: { openOn: vi.fn(), redraw: vi.fn() },
            arrangement: new PanelArrangement(() => window.localStorage),
            autoboot: vi.fn(),
            driveSource: { connect: vi.fn(), connected: false, createBlank: vi.fn() },
            machineSwitch: new MachineSwitch({
                model: machine.model,
                processor: machine.processor,
                urlState,
                modals: { confirm: async () => false },
            }),
            urlState,
            modals,
            recent,
            isSnapshotFile: () => false,
            loadSnapshot: async () => false,
        });
        disposers.push(() => mediaWindow.dispose());
        return { machine, urlState, drives, media, mediaWindow };
    };
    const withOperations = ({ machine, urlState, media }, modals) => {
        const { processor, model } = machine;
        const loop = Object.assign(new EventTarget(), { hold: () => () => {}, replacingState: () => {} });
        const operations = new MachineOperations({ processor, model, loop, media });
        const ui = new SnapshotUI({ operations, processor, model, video: { paint: vi.fn() }, urlState, modals, loop });
        return { operations, ui };
    };
    const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
    const search = async (query) => {
        const box = document.getElementById("media-search");
        box.value = query;
        box.dispatchEvent(new Event("input"));
        await vi.waitFor(() =>
            expect(document.querySelector("#media-list .media-row-main")?.title).toMatch(new RegExp(query, "i")),
        );
        return box;
    };
    const rowDetail = (title) =>
        [...document.querySelectorAll("#media-list .media-row-main")]
            .find((row) => text(row.querySelector(".title")) === title)
            ?.querySelector(".detail");
    const expectRowDetail = (title, matcher) =>
        vi.waitFor(() => expect(text(rowDetail(title) ?? { textContent: "(no row)" })).toMatch(matcher));
    const publicFile = (relative) => readFileSync(path.join(RepoRoot, "public", relative));
    const dropOnPage = (name, bytes) => dropFilesOnPage([[name, bytes]]);
    const dropFilesOnPage = (files) => {
        const event = new Event("drop", { bubbles: true, cancelable: true });
        const dropped = files.map(([name, bytes]) => new File([bytes], name));
        Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"], files: dropped } });
        document.body.dispatchEvent(event);
    };

    it("loads the built-in Elite into drive 0 from the list, names it in the URL and catalogues it", async () => {
        const { machine, urlState, media, mediaWindow } = await setUp();
        const mediaEvents = [];
        media.slots.addEventListener(SlotChangedEvent.type, ({ slot }) => {
            if (!slot.busy) mediaEvents.push(slot.urlParams());
        });

        mediaWindow.open();
        const search = document.getElementById("media-search");
        search.value = "elite";
        search.dispatchEvent(new Event("input"));
        await vi.waitFor(() =>
            expect(document.querySelector("#media-list .media-row-main .title")?.textContent).toBe("Elite"),
        );
        document.querySelector("#media-list .media-row-main").click();

        await vi.waitFor(() => expect(machine.processor.fdc.drives[0].disc?.name).toBe("elite.ssd"));
        expect(urlState.params.disc1).toBe("elite.ssd");
        expect(mediaEvents).toEqual([{ disc: undefined, disc1: "elite.ssd" }]);
        expect(mediaWindow.isOpen).toBe(false);
        expect(document.querySelector('.bay[data-drive="0"] .bay-dfs').textContent).toBe("Elite (05)");

        await machine.runUntilInput();
        const seen = [];
        machine.captureText((element) => seen.push(element.text));
        await machine.type("*CAT");
        await machine.runUntilInput();

        const catalogue = seen.join("\n");
        expect(catalogue).toContain("Elite");
        expect(catalogue).toContain("LOAD");
    });

    it("rejects a disc that is not there and leaves the drive empty", async () => {
        const { machine, drives, media } = await setUp();
        expect(machine.processor.fdc.drives[0].disc).toBeUndefined();
        await expect(media.loadDiscImage("nosuch.ssd", drives.layoutForDrive(0))).rejects.toThrow(
            "Unable to load discs/nosuch.ssd, http code 404",
        );
        expect(machine.processor.fdc.drives[0].disc).toBeUndefined();
        await machine.runUntilInput();
    });

    it("keeps the disc dropped in while a slower load was still on its way", async () => {
        const { machine, urlState, media, mediaWindow } = await setUp();
        let finishSlow;
        media.addSource("sth", () => new Promise((resolve) => (finishSlow = resolve)));
        media.addLister("sth", async () => [
            { ref: "sth:Slow/Slow.zip", kind: "disc", title: "Slow", publisher: "", detail: "", source: "sth" },
        ]);
        mediaWindow.open();
        await search("slow");
        document.querySelector("#media-list .media-row-main").click();
        await vi.waitFor(() => expect(document.querySelector('.bay[data-drive="0"]').dataset.state).toBe("busy"));

        dropOnPage("Welcome.ssd", publicFile("discs/Welcome.ssd"));
        await vi.waitFor(() => expect(machine.processor.fdc.drives[0].disc?.name).toBe("Welcome.ssd"));
        finishSlow({ name: "Slow.ssd", data: publicFile("discs/elite.ssd"), ignored: [] });
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(machine.processor.fdc.drives[0].disc.name).toBe("Welcome.ssd");
        expect(urlState.params.disc1).toBeUndefined();
        expect(text(document.querySelector('.bay[data-drive="0"] .bay-title'))).toBe("Welcome.ssd");
        expect(text(document.querySelector('#leds .slot-readout[data-slot="0"] .name'))).toBe("Welcome");
        await search("");
        await expectRowDetail("Welcome.ssd", /in drive 0/);
        expect(text(rowDetail("Slow"))).not.toContain("in drive");
    });

    it("restores a saved state's disc, URL and pitch, and leaves everything alone when it cannot", async () => {
        const parts = await setUp();
        const { machine, urlState, drives, media, mediaWindow } = parts;
        const modals = { showError: vi.fn() };
        const { operations, ui } = withOperations(parts, modals);
        mediaWindow.open();
        await search("elite");
        document.querySelector("#media-list .media-row-main").click();
        await vi.waitFor(() => expect(machine.processor.fdc.drives[0].disc?.name).toBe("elite.ssd"));
        await machine.runUntilInput();
        const snapshot = operations.snapshot();

        media.slots.eject(media.slots.drive(0));
        mediaWindow.open();
        await search("welcome");
        document.querySelector("#media-list .media-row-main").click();
        await vi.waitFor(() => expect(machine.processor.fdc.drives[0].disc?.name).toBe("Welcome.ssd"));
        drives.setTracksPerStep(0, 2);
        expect(urlState.params.drive0Tracks).toBe("40");

        await operations.restore(snapshot);
        expect(machine.processor.fdc.drives[0].disc.name).toBe("elite.ssd");
        expect(urlState.params.disc1).toBe("elite.ssd");
        const bay = document.querySelector('.bay[data-drive="0"]');
        expect(text(bay.querySelector(".bay-title"))).toBe("Elite");
        const shownPitch = bay.querySelector('input[value="40"]').checked ? 2 : 1;
        expect(shownPitch).toBe(machine.processor.fdc.drives[0].tracksPerStep);

        const broken = JSON.parse(snapshotToJSON(snapshot));
        broken.media.disc1 = "nosuch.ssd";
        const restored = await ui.loadStateFromFile(null, new TextEncoder().encode(JSON.stringify(broken)).buffer);
        expect(restored).toBe(false);
        expect(modals.showError).toHaveBeenCalled();
        expect(machine.processor.fdc.drives[0].disc.name).toBe("elite.ssd");
        expect(urlState.params.disc1).toBe("elite.ssd");
    });

    it("keeps the URL and the machine agreeing through a startup load, the switch, an eject and a boot", async () => {
        const { machine, urlState, drives, media, mediaWindow } = await setUp({
            search: "?disc=elite.ssd&drive0Tracks=40",
            driveTracks: [DriveTracks.forty, DriveTracks.auto],
        });
        await media.slots.load(media.slots.drive(0), describeRef("elite.ssd", "disc"));
        mediaWindow.open();
        const bay = (driveIndex) => document.querySelector(`.bay[data-drive="${driveIndex}"]`);
        expect(text(bay(0).querySelector(".bay-sub"))).toBe("40 track · 1 side · built in");
        expect(bay(0).querySelector('input[value="40"]').checked).toBe(true);

        drives.setTracksPerStep(0, 1);
        expect(urlState.params.drive0Tracks).toBe("80");
        expect(machine.processor.fdc.drives[0].tracksPerStep).toBe(1);

        media.slots.eject(media.slots.drive(0));
        expect(urlState.params.disc).toBeUndefined();
        expect(urlState.params.disc1).toBeUndefined();
        expect(text(bay(0).querySelector(".bay-title"))).toBe("");

        await search("welcome");
        document.querySelector("#media-list .media-row .media-target").click();
        await vi.waitFor(() => expect(machine.processor.fdc.drives[1].disc?.name).toBe("Welcome.ssd"));
        expect(urlState.params.disc2).toBe("Welcome.ssd");

        const reset = vi.spyOn(machine.processor, "reset");
        mediaWindow.open();
        const box = await search("elite");
        box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        await vi.waitFor(() => expect(machine.processor.fdc.drives[0].disc?.name).toBe("elite.ssd"));
        expect(urlState.params.autoboot).toBe(true);
        expect(urlState.params.disc1).toBe("elite.ssd");
        expect(reset).toHaveBeenCalledWith(true);

        mediaWindow.open();
        await search("");
        await expectRowDetail("Elite", /in drive 0/);
        await expectRowDetail("Welcome", /in drive 1/);
    });

    describe("save files shared with a headless MachineSession", () => {
        const sessions = [];
        afterEach(() => sessions.splice(0).forEach((session) => session.destroy()));

        const headless = async () => {
            const session = await bootedSession();
            sessions.push(session);
            return {
                load: {
                    reference: (ref) => session.loadDiscImage(ref),
                    file: (name) => session.loadDisc(path.join(RepoRoot, "public/discs", name)),
                },
                enter: async (line) => {
                    await session.type(line);
                    return (await session.runUntilPrompt(30)).screenText;
                },
                save: () => snapshotToJSON(session.saveSnapshot()),
                restore: (json) => session.loadSnapshot(snapshotFromJSON(json)),
            };
        };

        const page = async () => {
            // The page's own video and sound chip, whose state a save file carries.
            const parts = await setUp({
                machineOptions: {
                    video: new Video(false, FbWidth * FbHeight, () => {}),
                    soundChip: new SoundChip(() => {}),
                },
            });
            const { machine, media } = parts;
            const { operations, ui } = withOperations(parts, {
                showError: (_, error) => {
                    throw error;
                },
            });
            await machine.runUntilInput();
            return {
                load: {
                    reference: (ref) => media.slots.load(media.slots.drive(0), describeRef(ref, "disc")),
                    file: (name) => media.loadDiscFile(name, new Uint8Array(publicFile(`discs/${name}`)), 0, "drop"),
                },
                enter: async (line) => {
                    const seen = [];
                    const capture = machine.captureText((element) => seen.push(element.text));
                    await machine.type(line);
                    await machine.runUntilInput();
                    capture.stop();
                    return seen.join("\n");
                },
                save: () => snapshotToJSON(operations.snapshot()),
                restore: async (json) =>
                    expect(await ui.loadStateFromFile(null, new TextEncoder().encode(json).buffer)).toBe(true),
            };
        };

        const ByReference = ["disc1", "disc1Crc32", "disc1Layout"];
        const Carried = ["disc1Crc32", "disc1ImageData", "disc1Layout", "disc1Name"];

        it.each([
            ["the session", "the page", "reference", headless, page, ByReference],
            ["the session", "the page", "file", headless, page, Carried],
            ["the page", "the session", "reference", page, headless, ByReference],
            ["the page", "the session", "file", page, headless, Carried],
        ])(
            "%s saves a disc it wrote to, %s restores it, the disc loaded by %s",
            async (_from, _to, form, writer, reader, keys) => {
                const from = await writer();
                await from.load[form]("Welcome.ssd");
                await from.enter("*SAVE MARK 1900 1910");
                const json = from.save();
                expect(Object.keys(snapshotFromJSON(json).media).sort()).toEqual(keys);

                const to = await reader();
                await to.load.reference("elite.ssd");
                await to.restore(json);

                expect(await to.enter("*CAT")).toContain("MARK");
            },
        );
    });

    describe("ordinary files dropped on a drive", () => {
        const latin1 = (text) => Uint8Array.from(text, (char) => char.charCodeAt(0));
        const helloProgram = latin1('\r\x00\x0a\x0e \xf1 "hello"\r\xff');
        const droppedFiles = [
            ["HELLO", helloProgram],
            ["DATA", latin1("SOME DATA")],
            ["DATA.inf", latin1("W.DATA  00001234 00005678 00000009 L\n")],
        ];
        const typed = async (machine, command) => {
            const seen = [];
            machine.captureText((element) => seen.push(element.text));
            await machine.type(command);
            await machine.runUntilInput();
            return seen.join("\n");
        };
        const expectDfsReads = async (machine) => {
            const info = await typed(machine, "*INFO *.*");
            expect(info).toMatch(/\$\.HELLO\s+FF1900 FF8023 000010/);
            expect(info).toMatch(/W\.DATA\s+L\s+001234 005678 000009/);
            expect(await typed(machine, 'CHAIN "HELLO"')).toContain("hello");
        };

        it("go onto a new disc in an empty drive, which DFS reads", async () => {
            const { machine } = await setUp();
            await machine.runUntilInput();
            dropFilesOnPage(droppedFiles);
            await vi.waitFor(() => expect(machine.processor.fdc.drives[0].disc?.name).toBe("HELLO.ssd"));
            await expectDfsReads(machine);
        });

        it("join the files on the disc in the drive when asked to, leaving them where they were", async () => {
            const choose = vi.fn(async () => DfsDropAnswer.add);
            const { machine } = await setUp({ modals: { choose, confirm: async () => true } });
            dropOnPage("elite.ssd", publicFile("discs/elite.ssd"));
            await vi.waitFor(() => expect(machine.processor.fdc.drives[0].disc?.name).toBe("elite.ssd"));
            await machine.runUntilInput();
            dropFilesOnPage(droppedFiles);
            await vi.waitFor(() => expect(choose).toHaveBeenCalled());
            expect(choose.mock.calls[0][0]).toBe(
                'Add $.HELLO, W.DATA to "Elite" in drive 0, or put them on a new disc in its place?',
            );
            await vi.waitFor(() =>
                expect(text(document.querySelector('.bay[data-drive="0"] .bay-dfs'))).toBe("Elite (06)"),
            );
            expect(machine.processor.fdc.drives[0].disc.name).toBe("elite.ssd");
            await expectDfsReads(machine);
            expect(await typed(machine, "*INFO $.EltCode")).toMatch(/\$\.EltCode\s+L\s+001128 001128 0050E8 15A/);
        });
    });
});
