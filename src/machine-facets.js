import {
    AndyView,
    bankView,
    describeBank,
    MainView,
    peekViewed,
    requireBank,
    ShadowView,
    sidewaysBanks,
    SidewaysEnd,
    SidewaysStart,
} from "./paging.js";
import { RomBankBytes, RomselAndy } from "./6502.js";

// Bit X of ACCCON: shadow RAM in place of main at &3000 to &7FFF.
const AccconShadowBit = 4;
const ShadowStart = 0x3000;
const CrtcRegisters = 18;
const ScreenWrapUnit = 0x800;
const RegisterNames = ["pc", "a", "x", "y", "s", "p"];
export const FrameWidth = 1024;
export const FrameHeight = 625;

/** The Master's private RAM at &8000 to &8FFF, where a `bank` is asked for or given. */
export const Andy = "andy";

/**
 * Which memory to use where the map is paged: `bank`, a sideways bank, or "andy" on a Master, at &8000 to &BFFF; and on
 * a Master `shadow`, shadow RAM (true) or main RAM (false) at &3000 to &7FFF. Either left out is as the machine has it.
 * @typedef {{bank?: number | "andy", shadow?: boolean}} Where
 */

const AsPaged = Object.freeze({});

function requireWhere({ bank, shadow }, model) {
    if (bank === Andy && !model.isMaster) throw new Error("Only a Master has ANDY");
    if (bank !== undefined && model.isAtom) throw new Error("An Atom has no sideways banks");
    if (bank !== Andy) requireBank(bank, model);
    if (shadow && !model.isMaster) throw new Error("Only a Master has shadow RAM");
}

/** Runs `run` with the memory `where` names paged in, and puts the map back after. */
function withPaging(cpu, { bank, shadow }, run) {
    requireWhere({ bank, shadow }, cpu.model);
    const pagesShadow = shadow !== undefined && cpu.model.isMaster;
    const { romsel, acccon, memStatOffset } = cpu;
    try {
        if (bank !== undefined) cpu.romSelect(bank === Andy ? romsel | RomselAndy : bank);
        if (pagesShadow) {
            cpu.writeAcccon(shadow ? acccon | AccconShadowBit : acccon & ~AccconShadowBit);
            // A Master stopped in its VDU driver sees &3000 to &7FFF by bit E, not X.
            cpu.memStatOffset = 0;
        }
        return run();
    } finally {
        if (bank !== undefined) cpu.romSelect(romsel);
        if (pagesShadow) cpu.writeAcccon(acccon);
        cpu.memStatOffset = memStatOffset;
    }
}

/** `beeb.memory` and `session.memory`: the host processor's memory. */
export class MachineMemory {
    constructor(cpu) {
        this._cpu = cpu;
        this.peek = this.peek.bind(this);
    }

    /**
     * The `length` bytes from `address`, read as a program reads them, so a device's register may change the device.
     * @param {number} address
     * @param {number} [length]
     * @param {Where} [where]
     * @returns {Uint8Array}
     */
    read(address, length = 1, where = {}) {
        const cpu = this._cpu;
        return withPaging(cpu, where, () => {
            const addresses = Array.from({ length }, (_, i) => (address + i) & 0xffff);
            if (addresses.some((at) => cpu.isDevice(at)))
                cpu.inputLog?.refuse("a read of a device register, which can change the device");
            return Uint8Array.from(addresses, (at) => cpu.readmem(at));
        });
    }

    /** Writes `bytes` from `address` on, as a program writes them: to a ROM does nothing, and to a device drives it. */
    write(address, bytes, where = {}) {
        const cpu = this._cpu;
        const repaged = where.bank !== undefined || where.shadow !== undefined;
        withPaging(cpu, where, () => {
            if (repaged) cpu.inputLog?.refuse("a write to memory paged in for that write alone");
            for (let i = 0; i < bytes.length; i++) {
                const at = (address + i) & 0xffff;
                if (!repaged) cpu.inputLog?.record({ kind: "write", address: at, value: bytes[i] });
                cpu.writemem(at, bytes[i]);
            }
        });
    }

    /**
     * The byte at `address`, changing nothing. Unless `where` says, it is the one the running program sees, even while
     * a Master is in its VDU driver, which sees other RAM. It can be passed on as a function by itself.
     * @param {number} address
     * @param {Where} [where]
     */
    peek(address, where) {
        if (where) requireWhere(where, this._cpu.model);
        return this._peek(address & 0xffff, where ?? AsPaged);
    }

    /**
     * The `length` bytes from `address`, as `peek` gives them.
     * @returns {Uint8Array}
     */
    peekRange(address, length, where = AsPaged) {
        requireWhere(where, this._cpu.model);
        return Uint8Array.from({ length }, (_, i) => this._peek((address + i) & 0xffff, where));
    }

    _peek(address, { bank, shadow }) {
        const cpu = this._cpu;
        if (bank !== undefined && address >= SidewaysStart && address < SidewaysEnd)
            return peekViewed(cpu, bank === Andy ? AndyView : bankView(bank), address);
        if (shadow !== undefined && address < SidewaysStart)
            return peekViewed(cpu, shadow ? ShadowView : MainView, address);
        return cpu.peekmemAsLanguage(address);
    }

    /** The sideways bank the processor sees at `address`, or "andy", or null outside &8000 to &BFFF and on an Atom. */
    bankAt(address) {
        const cpu = this._cpu;
        if (address < SidewaysStart || address >= SidewaysEnd || cpu.model.isAtom) return null;
        return cpu.isBankPagedAt(cpu.pagedBank, address) ? cpu.pagedBank : Andy;
    }

    /**
     * Whether the running program sees shadow RAM rather than main RAM at `address`: only ever at &3000 to &7FFF on a
     * Master. Code in the MOS's VDU driver may see the other, as `read` does when stopped there.
     */
    shadowAt(address) {
        const { model, acccon } = this._cpu;
        return model.isMaster && address >= ShadowStart && address < SidewaysStart && !!(acccon & AccconShadowBit);
    }

    /**
     * Puts `bytes`, an ArrayBuffer or array of at most 16K, in sideways bank `bank` in place of all it held, the rest of the bank zeroed, as a
     * change of ROM chip would. The MOS only looks at what a bank holds at a reset.
     */
    loadBank(bank, bytes) {
        const cpu = this._cpu;
        if (cpu.model.isAtom) throw new Error("An Atom has no sideways banks");
        requireBank(bank ?? null, cpu.model);
        const data = new Uint8Array(bytes);
        if (data.length > RomBankBytes) throw new RangeError(`A sideways bank holds ${RomBankBytes} bytes at most`);
        cpu.inputLog?.refuse("a sideways bank being loaded");
        const held = cpu.romBank(bank);
        held.fill(0);
        held.set(data);
        cpu.fitBank(bank);
    }

    /**
     * The bank a program pages in by writing `number` to ROMSEL, as &F4 holds: a Model B may have only four, and an
     * Atom has none, so null.
     */
    bankPagedBy(number) {
        return this._cpu.model.isAtom ? null : this._cpu.bankPagedBy(number);
    }

    /**
     * The sideways banks, lowest first: `holds` is the title and version of the bank's ROM, "sideways RAM" or "empty".
     * @returns {{bank: number, holds: string}[]}
     */
    banks() {
        const cpu = this._cpu;
        if (cpu.model.isAtom) return [];
        return sidewaysBanks(cpu.model).map((bank) => ({ bank, holds: describeBank(cpu, bank) }));
    }
}

/**
 * `beeb.debug` and `session.debug`. Each `on` method calls its listener as the machine runs, until `remove()` on what
 * it returns. The machine runs more slowly while it has any. What a listener returns is ignored; one that throws stops
 * the machine, as a fault in the emulator does.
 */
export class MachineDebug {
    constructor(cpu, memory) {
        this._cpu = cpu;
        this._memory = memory;
        this._listeners = 0;
    }

    /** Whether any listener added here has yet to be removed. */
    get listening() {
        return this._listeners > 0;
    }

    /** Pulses the system VIA's vertical sync input, as the 6845 does each frame, so a program may be interrupted. */
    vsync() {
        const cpu = this._cpu;
        if (cpu.model.isAtom) throw new Error("An Atom has no system VIA to give a vsync");
        cpu.inputLog?.refuse("a vsync from the host");
        // Both edges, leaving the line as the 6845 has it, so it counts even during a frame's own pulse.
        const { ca1 } = cpu.sysvia;
        cpu.sysvia.setca1(!ca1);
        cpu.sysvia.setca1(ca1);
    }

    _listen(hook, call) {
        const handler = hook.add((...args) => {
            call(...args);
        });
        let removed = false;
        this._listeners++;
        return {
            remove: () => {
                if (removed) return;
                handler.remove();
                removed = true;
                this._listeners--;
            },
        };
    }

    /** Calls `listener(pc, opcode)` before each instruction. */
    onInstruction(listener) {
        return this._listen(this._cpu.debugInstruction, listener);
    }

    /**
     * Calls `listener(address, value, pc)` before each write, `pc` being where the processor has read to: past the
     * opcode and what it has taken of the operand.
     */
    onWrite(listener) {
        const cpu = this._cpu;
        return this._listen(cpu.debugWrite, (address, value) => listener(address, value, cpu.pc));
    }

    /** Calls `listener(kind, returnsTo)` as each interrupt is taken, `kind` being "irq" or "nmi". */
    onInterrupt(listener) {
        return this._listen(this._cpu.debugInterrupt, listener);
    }

    /**
     * The instruction at `address`, read as `memory.peek` reads, or from `bytes` where those are given.
     * @param {number} address
     * @param {{bytes?: ArrayLike<number>}} [options]
     * @returns {{text: string, next: number}} `next` being the address after it
     */
    disassemble(address, { bytes = [] } = {}) {
        const reader = this._cpu.disassembler.reading((at) => {
            const offset = (at - address) & 0xffff;
            return offset < bytes.length ? bytes[offset] : this._memory.peek(at);
        });
        const [text, next] = reader.disassemble(address, true);
        return { text, next };
    }
}

/**
 * The host processor's registers; `p` is the flags as a byte.
 * @returns {{pc: number, a: number, x: number, y: number, s: number, p: number}}
 */
export function registersOf(cpu) {
    return { pc: cpu.pc, a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p.asByte() };
}

/** Sets those of the registers `registersOf` gives that `values` has. */
export function setRegistersOf(cpu, values) {
    const unknown = Object.keys(values).filter((name) => !RegisterNames.includes(name));
    if (unknown.length) throw new Error(`Unknown registers: ${unknown.join(", ")}`);
    cpu.inputLog?.refuse("the registers being set");
    const { pc, p, ...bytes } = values;
    for (const [name, value] of Object.entries(bytes)) if (value !== undefined) cpu[name] = value & 0xff;
    if (pc !== undefined) {
        cpu.pc = pc & 0xffff;
        cpu.debugInstruction.forgetStop();
    }
    if (p !== undefined) cpu.p.setFromByte(p);
}

/**
 * The video as the machine has set it up, or null on an Atom, which has no 6845 or video ULA.
 *
 * `crtc` is the 6845's registers; `palette` the video ULA's colours as written; `wrap` how many
 * bytes IC32 takes off a screen address that passes &8000, which is the size of a bitmap mode's screen; and `shadow`
 * whether a Master is showing shadow RAM.
 */
export function videoStateOf(cpu) {
    const { video, model } = cpu;
    if (model.isAtom) return null;
    return {
        crtc: Array.from(video.regs.subarray(0, CrtcRegisters)),
        palette: Array.from(video.actualPal),
        wrap: video.screenSubtract * ScreenWrapUnit,
        shadow: !!cpu.videoDisplayPage,
    };
}

/** The callbacks of `beeb.video.onFrame` and `session.video.onFrame`, the frame hook docs/embedding.md describes. */
export class FrameHook {
    /** @param {(error: unknown) => void} onError given what a callback throws */
    constructor(onError) {
        this._callbacks = new Set();
        this._onError = onError;
    }

    get wanted() {
        return this._callbacks.size > 0;
    }

    /** @returns {{ remove: () => void }} */
    add(callback) {
        this._callbacks.add(callback);
        return { remove: () => this._callbacks.delete(callback) };
    }

    /** Tells each callback of the whole frame `video` has just painted. */
    tell(video, { minx, miny, maxx, maxy }) {
        const frame = {
            pixels: new Uint8ClampedArray(video.fb32.buffer, video.fb32.byteOffset, FrameWidth * FrameHeight * 4),
            width: FrameWidth,
            height: FrameHeight,
            minx,
            miny,
            maxx,
            maxy,
            fieldCount: video.fieldCount,
            displayed: Object.freeze(video.displayedArea()),
        };
        for (const callback of [...this._callbacks]) {
            try {
                callback(frame);
            } catch (error) {
                this._onError(error);
            }
        }
    }

    clear() {
        this._callbacks.clear();
    }
}
