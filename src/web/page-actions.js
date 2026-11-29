import { downloadDriveData } from "./dom-utils.js";
import { noteFeature } from "./analytics.js";
import { reportLoadFailure } from "./reporting.js";

const UnloadWarning =
    "It seems like you're still using the emulator. If you're in Chrome, it's impossible for jsbeeb to prevent some shortcuts (like ctrl-W) from performing their default behaviour (e.g. closing the window).\n" +
    "As a workaround, create an 'Application Shortcut' from the Tools menu.  When jsbeeb runs as an application, it *can* prevent ctrl-W from closing the window.";

/**
 * The page around the emulator: the reset menu items and the filestore
 * upload and download, what focus and unload do to the machine, the dialogs
 * a URL can ask for, and the version stamp.
 */
export class PageActions {
    constructor({ loop, processor, keyboard, audioHandler, rewindUI, modals, parsedQuery, version }) {
        this.processor = processor;
        this.rewindUI = rewindUI;
        this.modals = modals;
        this.pageListeners = new AbortController();
        const { signal } = this.pageListeners;

        for (const el of document.querySelectorAll(".initially-hidden")) el.classList.remove("initially-hidden");
        document.getElementById("paste-form").addEventListener("submit", (event) => event.preventDefault());

        window.addEventListener(
            "blur",
            () => {
                keyboard.clearKeys();
                loop.setEmulationLead(audioHandler.setWindowFocused(false));
            },
            { signal },
        );
        window.addEventListener("focus", () => loop.setEmulationLead(audioHandler.setWindowFocused(true)), { signal });

        window.addEventListener(
            "beforeunload",
            (event) => {
                if (!loop.isRunning() || !processor.sysvia.hasAnyKeyDown()) return;
                event.preventDefault();
                event.returnValue = UnloadWarning;
            },
            { signal },
        );

        document.getElementById("hard-reset").addEventListener("click", (event) => {
            event.preventDefault();
            this.hardReset();
        });
        document.getElementById("soft-reset").addEventListener("click", (event) => {
            event.preventDefault();
            this.softReset();
        });
        if (!processor.econet) document.getElementById("fsmenuitem").style.display = "none";
        document.getElementById("download-filestore-link").addEventListener("click", () => this.downloadFilestore());
        document.getElementById("fs_load").addEventListener("change", async (evt) => {
            if (evt.target.files.length === 0) return;
            noteFeature(evt.target, "upload");
            const file = evt.target.files[0];
            try {
                await this.uploadFilestore(file);
            } catch (error) {
                reportLoadFailure(file.name, error);
            }
            evt.target.value = ""; // clear so if the user picks the same file again after a reset we get a "change"
        });

        if (Object.hasOwn(parsedQuery, "about")) modals.show("info");
        if (Object.hasOwn(parsedQuery, "pp-tos")) modals.show("pp-tos");

        const versionElement = document.getElementById("jsbeeb-version");
        if (versionElement) versionElement.textContent = `Version ${version}`;
    }

    /** Stops listening to the window and document; the elements go with the page. */
    dispose() {
        this.pageListeners.abort();
    }

    hardReset() {
        this.rewindUI.reset();
        this.processor.reset(true);
    }

    softReset() {
        this.processor.inputLog?.record({ kind: "reset" });
        this.processor.reset(false);
    }

    async uploadFilestore(file) {
        const { processor } = this;
        if (!processor.filestore) return;
        processor.filestore.scsi = new Uint8Array(await file.arrayBuffer());

        processor.filestore.PC = 0x400;
        processor.filestore.SP = 0xff;
        processor.filestore.A = 1;
        processor.filestore.emulationSpeed = 0;

        // Reset any open receive blocks
        processor.econet.receiveBlocks = [];
        processor.econet.nextReceiveBlockNumber = 1;

        this.modals.hide("econetfs");
    }

    downloadFilestore() {
        if (!this.processor.filestore) return;
        downloadDriveData(this.processor.filestore.scsi, "scsi", ".dat");
    }
}
