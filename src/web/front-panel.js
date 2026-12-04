import { toast } from "./toast.js";
import { noteFeature } from "./analytics.js";
import { shortcutLabel } from "./shortcuts.js";
import { TickEvent } from "./emulation-loop.js";
import { FirstOutputEvent, PrinterOutputEvent } from "../printer.js";
import { Light, LightsEvent } from "./lights.js";

const VirtualMhzUpdateMs = 3333;
const LightIds = {
    [Light.cassette]: "motorlight",
    [Light.capsLock]: "capslight",
    [Light.shiftLock]: "shiftlight",
    [Light.drive0]: "drive0",
    [Light.drive1]: "drive1",
    [Light.network]: "networklight",
};

class PanelLight {
    constructor(name) {
        this.dom = document.getElementById(name);
        this.on = false;
    }

    update(val) {
        if (val === this.on) return;
        this.on = val;
        this.dom.classList.toggle("on", this.on);
    }
}

/**
 * The furniture around the screen: the keyboard, drive and cassette lights,
 * the speed readout, and the pop-up window the printer prints into.
 */
export class FrontPanel {
    constructor({ model, printer, loop, operations }) {
        this.model = model;
        this.printer = printer;
        this.printerWindow = null;
        this.printerTextArea = null;
        loop.addEventListener(TickEvent.type, () => this.syncSpeed());
        this.lights = operations.fittedLights.map((light) => ({ light, shown: new PanelLight(LightIds[light]) }));
        operations.addEventListener(LightsEvent.type, ({ lit }) => this.showLights(lit));
        this.showLights(operations.lights);
        printer.addEventListener(PrinterOutputEvent.type, ({ char }) => this.printChar(char));
        printer.addEventListener(FirstOutputEvent.type, () =>
            toast(`Printer output is being kept. Press ${shortcutLabel("Alt-B")} to open the printer window.`, {
                title: "Printer",
                quietKey: "quietPrinterOutput",
            }),
        );

        this.loop = loop;
        this.speedNormal = document.getElementById("speed-normal");
        this.speedTurbo = document.getElementById("speed-turbo");
        this.virtualMhz = document.querySelector("#leds .virtualMHz");
        this.speedy = false;
        this.virtualMhzShownAt = performance.now();

        this.updateLedVisibility();
    }

    updateLedVisibility() {
        for (const el of document.querySelectorAll(".bbc-only")) {
            el.style.display = this.model.isAtom ? "none" : "";
        }
        for (const el of document.querySelectorAll(".drives-only")) {
            el.style.display = this.model.hasDiscDrives ? "" : "none";
        }
    }

    showLights(lit) {
        for (const { light, shown } of this.lights) shown.update(lit.has(light));
    }

    syncSpeed() {
        const { loop } = this;
        const speedy = loop.isSpeedy();
        if (speedy !== this.speedy) {
            this.speedy = speedy;
            this.speedNormal.hidden = speedy;
            this.speedTurbo.hidden = !speedy;
        }
        const now = performance.now();
        if (now - this.virtualMhzShownAt >= VirtualMhzUpdateMs) {
            this.virtualMhzShownAt = now;
            const mhz = loop.takeVirtualMhz();
            if (mhz !== null) this.virtualMhz.textContent = mhz.toFixed(1);
        }
    }

    /** What the printer prints lands in its window, when one is open. */
    printChar(char) {
        if (this.printerTextArea) this.printerTextArea.value += char;
    }

    checkPrinterWindow() {
        if (this.printerWindow && !this.printerWindow.closed) return;

        this.printerWindow = window.open("", "_blank", "height=300,width=400");
        if (!this.printerWindow) {
            toast(
                `The printer output window was blocked. Allow pop-up windows for this site, then press ${shortcutLabel("Alt-B")} again.`,
                {
                    title: "Printer",
                },
            );
            return;
        }
        this.printerWindow.document.write(
            '<textarea id="text" rows="15" cols="40" placeholder="Printer outputs here..."></textarea>',
        );
        this.printerTextArea = this.printerWindow.document.getElementById("text");
        this.printerTextArea.value = this.printer.text;
        noteFeature("printer", "open");
    }
}
