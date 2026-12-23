import { describe, it, expect, beforeEach } from "vitest";
import { FirstOutputEvent, MaxBufferedChars, Printer, PrinterOutputEvent } from "../../src/printer.js";
import { UserVia } from "../../src/via.js";
import { Scheduler } from "../../src/scheduler.js";
import { IntCa1, PcrCa2High, PcrCa2Low, ViaRegister } from "./helpers.js";

const { ORAnh, PCR, IFR } = ViaRegister;

function makeUserVia() {
    return new UserVia({ interrupt: 0 }, new Scheduler(), { read: () => 0xff, write: () => {} });
}

function print(uservia, text) {
    for (const char of text) {
        uservia.write(ORAnh, char.charCodeAt(0));
        uservia.write(PCR, PcrCa2High);
        uservia.write(PCR, PcrCa2Low);
    }
}

describe("Printer", () => {
    let uservia;

    beforeEach(() => {
        uservia = makeUserVia();
    });

    function attach(printer) {
        uservia.ca2changecallback = (level, output) => printer.outputStrobe(level, output);
        printer.attach({ uservia, replaying: false });
        return printer;
    }

    describe("acknowledging characters", () => {
        it("acks each character with no printer window open", () => {
            attach(new Printer());

            print(uservia, "A");

            expect(uservia.read(IFR) & IntCa1).toBe(IntCa1);
        });

        it("acks every character of a run", () => {
            attach(new Printer());

            for (const char of "HELLO") {
                print(uservia, char);
                expect(uservia.read(IFR) & IntCa1).toBe(IntCa1);
                uservia.write(IFR, 0x7f);
            }
        });
    });

    describe("buffering", () => {
        it("keeps output printed with no window open", () => {
            const printer = attach(new Printer());

            print(uservia, "HELLO");

            expect(printer.text).toBe("HELLO");
        });

        it("keeps the most recent output when the bound is passed", () => {
            const printer = attach(new Printer());

            const printed = "0123456789".repeat(Math.ceil(MaxBufferedChars / 10) + 1);
            print(uservia, printed);

            expect(printer.text.length).toBe(MaxBufferedChars);
            expect(printer.text).toBe(printed.slice(-MaxBufferedChars));
        });

        it("keeps only what is printed after it is cleared", () => {
            const printer = attach(new Printer());

            print(uservia, "0123456789".repeat(MaxBufferedChars / 10 + 1));
            printer.clear();
            expect(printer.text).toBe("");
            print(uservia, "AFTER");

            expect(printer.text).toBe("AFTER");
        });
    });

    describe("live output", () => {
        it("reports each character as it is printed", () => {
            const seen = [];
            const printer = attach(new Printer());
            printer.addEventListener(PrinterOutputEvent.type, ({ char }) => seen.push(char));

            print(uservia, "HI");

            expect(seen).toEqual(["H", "I"]);
        });

        it("offers the buffered text to a window opened part way through", () => {
            let windowText = "";
            const printer = attach(new Printer());
            printer.addEventListener(PrinterOutputEvent.type, ({ char }) => {
                windowText += char;
            });

            print(uservia, "BEFORE ");
            windowText = printer.text;
            print(uservia, "AFTER");

            expect(windowText).toBe("BEFORE AFTER");
        });
    });

    describe("first output notice", () => {
        it("reports only the first character printed", () => {
            let notices = 0;
            attach(new Printer()).addEventListener(FirstOutputEvent.type, () => notices++);

            print(uservia, "HELLO");

            expect(notices).toBe(1);
        });

        it("says nothing until something is printed", () => {
            let notices = 0;
            attach(new Printer()).addEventListener(FirstOutputEvent.type, () => notices++);

            expect(notices).toBe(0);
        });
    });
});
