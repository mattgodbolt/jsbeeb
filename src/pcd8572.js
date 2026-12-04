// The Master Compact's PCD8572: 128 bytes of I2C EEPROM, which MOS 5.x reads and writes as its CMOS RAM, bit-banged
// on system VIA PB5 (clock) and PB4 (data). Datasheet:
// https://github.com/bitshifters/bbc-documents/blob/master/ICs/PCD8572%201%20Kbit%20EEPROM/PCD8572-Microchip.pdf

const EepromBytes = 128;
const AddressMask = EepromBytes - 1;
// 1010 then A2 to A0, which the Compact ties low, then the read bit.
const WriteAddress = 0xa0;
const ReadAddress = 0xa1;
const BitsPerByte = 8;
const AckClock = BitsPerByte + 1;

// defaultEEPROMContents, &9E54 in MOS 5.10's UTILS.
const MosDefaults = [
    0x00, 0xfe, 0x00, 0xeb, 0x00, 0xed, 0xff, 0xff, 0x00, 0x00, 0xf7, 0xe3, 0x20, 0x08, 0x0a, 0x2c, 0x80, 0x00, 0x03,
];
// What MOS 5.10's options reset leaves in the last byte, when it held 0: it writes (byte 127 AND &80) EOR &B0 to
// address &FF, which the 128-byte part takes as 127.
const ResetLastByte = 0xb0;
const defaultEeprom = Object.freeze([
    ...MosDefaults,
    ...Array(EepromBytes - MosDefaults.length - 1).fill(0),
    ResetLastByte,
]);
const EconetStationByte = 0;

const Phase = Object.freeze({
    idle: "idle",
    deviceAddress: "deviceAddress",
    wordAddress: "wordAddress",
    writeData: "writeData",
    readData: "readData",
});

export { defaultEeprom };

export const EepromStorageFormat = Object.freeze({ key: "compactEeprom", parse: eepromStore });

/** A copy of `bytes` as the whole chip; throws on any other shape. */
export function eepromStore(bytes) {
    if (
        !Array.isArray(bytes) ||
        bytes.length !== EepromBytes ||
        !bytes.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 0xff)
    )
        throw new Error(`the settings are not ${EepromBytes} bytes`);
    return [...bytes];
}

export class Pcd8572 {
    /**
     * @param {{load(): number[] | null, save(data: number[]): void} | null} persistence where the chip's bytes are
     *   kept between pages, as cmos.js's `localStoragePersistence` gives
     * @param {{stationId: number} | null} [econet] fitted Econet, whose station number the chip is given
     */
    constructor(persistence, econet) {
        this.store = persistence?.load() ?? [...defaultEeprom];
        this.persistence = persistence;
        if (econet) this.store[EconetStationByte] = econet.stationId;
        // A replay repeats writes the machine made, or makes some it never will (a rewind preview), so it keeps none.
        this.replaying = () => false;
        this.beforeSession = null;
        this._resetBus();
        // What the machine has written, which a restore leaves alone: the settings a page loads next.
        this.kept = [...this.store];
        this.persistence?.save(this.kept);
    }

    _resetBus() {
        this.scl = true;
        this.sda = true;
        // The chip's own pull on the data line: true leaves it to the pull-up.
        this.sdaOut = true;
        this.phase = Phase.idle;
        this.clocks = 0;
        this.shift = 0;
        this.address = 0;
        this.masterAcked = false;
    }

    /** Takes up the clock and data lines as port B leaves them, acting on each edge and START or STOP between. */
    setLines(scl, sda) {
        const { scl: wasScl, sda: wasSda } = this;
        this.scl = scl;
        this.sda = sda;
        if (wasScl && scl) {
            if (wasSda && !sda) this._start();
            else if (!wasSda && sda) this._stop();
        } else if (!wasScl && scl) {
            this._rise(sda);
        } else if (wasScl && !scl) {
            this._fall();
        }
    }

    _start() {
        this.phase = Phase.deviceAddress;
        this.clocks = 0;
        this.sdaOut = true;
    }

    _stop() {
        this.phase = Phase.idle;
        this.sdaOut = true;
    }

    _receiving() {
        return this.phase === Phase.deviceAddress || this.phase === Phase.wordAddress || this.phase === Phase.writeData;
    }

    _rise(sda) {
        if (this.phase === Phase.idle || this.clocks === AckClock) return;
        if (this.clocks < BitsPerByte) {
            if (this._receiving()) this.shift = ((this.shift << 1) | (sda ? 1 : 0)) & 0xff;
        } else if (this.phase === Phase.readData) {
            this.masterAcked = !sda;
        }
        this.clocks++;
    }

    _fall() {
        if (this.phase === Phase.idle) return;
        if (this.clocks === BitsPerByte) {
            this.sdaOut = this.phase === Phase.readData || !this._takeByte();
        } else if (this.clocks === AckClock) {
            this.clocks = 0;
            this.sdaOut = true;
            this._afterAck();
        } else if (this.phase === Phase.readData && this.clocks > 0) {
            this.sdaOut = !!(this.shift & (0x80 >> this.clocks));
        }
    }

    /** Acts on a byte received, saying whether it is acknowledged. */
    _takeByte() {
        switch (this.phase) {
            case Phase.deviceAddress:
                return this.shift === WriteAddress || this.shift === ReadAddress;
            case Phase.wordAddress:
                this.address = this.shift & AddressMask;
                return true;
            case Phase.writeData:
                this._write(this.address, this.shift);
                this.address = (this.address + 1) & AddressMask;
                return true;
        }
        return false;
    }

    _afterAck() {
        switch (this.phase) {
            case Phase.deviceAddress:
                if (this.shift === WriteAddress) this.phase = Phase.wordAddress;
                else if (this.shift === ReadAddress) this._send();
                else this.phase = Phase.idle;
                break;
            case Phase.wordAddress:
                this.phase = Phase.writeData;
                break;
            case Phase.readData:
                this.address = (this.address + 1) & AddressMask;
                if (this.masterAcked) this._send();
                else this.phase = Phase.idle;
                break;
        }
    }

    _send() {
        this.phase = Phase.readData;
        this.shift = this.store[this.address];
        this.sdaOut = !!(this.shift & 0x80);
    }

    _write(address, value) {
        this.store[address] = value;
        if (!this.persistence || this.replaying()) return;
        this.kept[address] = value;
        this.persistence.save(this.kept);
    }

    snapshotState() {
        const { store, scl, sda, sdaOut, phase, clocks, shift, address, masterAcked } = this;
        return { store: [...store], scl, sda, sdaOut, phase, clocks, shift, address, masterAcked };
    }

    /** Keeps nothing restored. */
    restoreState(state) {
        const { scl, sda, sdaOut, phase, clocks, shift, address, masterAcked } = state;
        if (!Object.values(Phase).includes(phase)) throw new Error(`Unknown EEPROM phase "${phase}"`);
        const store = eepromStore(state.store);
        Object.assign(this, { store, scl, sda, sdaOut, phase, clocks, shift, address, masterAcked });
    }

    /** Joins a shared session, whose snapshot then brings in the host's chip: until it is left nothing is stored. */
    joinSession() {
        if (!this.beforeSession) this.beforeSession = { persistence: this.persistence, store: this.store };
        this.store = [...this.store];
        this.persistence = null;
    }

    /** Back to this machine's own settings, as they were before the session. */
    leaveSession() {
        if (!this.beforeSession) return;
        Object.assign(this, this.beforeSession);
        this.beforeSession = null;
    }

    /** The bus as the chip sees it, whether it lets SDA high, what it is doing, and its 128 bytes. */
    inspect() {
        const { scl, sda, sdaOut, phase, address } = this;
        return { scl, sda, sdaOut, phase, address, bytes: [...this.store] };
    }
}
