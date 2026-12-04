const BitsPerByte = 8;

/**
 * An I2C master bit-banging a bus, as MOS 5.10 does the Master Compact's EEPROM, one line changing at a time.
 *
 * @param {{drive(scl: boolean, sda: boolean): void, data(): boolean}} bus `drive` sets the master's own pull on each
 *   line, true letting it go high; `data` reads SDA's level
 * @param {number} deviceAddress the device's write address; its read address is one more
 */
export function i2cMaster({ drive, data }, deviceAddress) {
    let scl = true;
    let sda = true;
    const set = (newScl, newSda) => {
        scl = newScl;
        sda = newSda;
        drive(scl, sda);
    };
    const clock = (bit) => {
        set(false, bit);
        set(true, bit);
        const seen = data();
        set(false, bit);
        return seen;
    };
    const master = {
        start() {
            if (!scl) set(false, true);
            set(true, true);
            set(true, false);
            set(false, false);
        },
        stop() {
            set(false, false);
            set(true, false);
            set(true, true);
        },
        /** Sends `byte`, saying whether it was acknowledged. */
        send(byte) {
            for (let bit = BitsPerByte - 1; bit >= 0; bit--) clock(!!(byte & (1 << bit)));
            return !clock(true);
        },
        receive(acknowledge) {
            let byte = 0;
            for (let bit = 0; bit < BitsPerByte; bit++) byte = (byte << 1) | (clock(true) ? 1 : 0);
            clock(!acknowledge);
            return byte;
        },
        write(address, ...bytes) {
            master.start();
            master.send(deviceAddress);
            master.send(address);
            for (const byte of bytes) master.send(byte);
            master.stop();
        },
        /** Sets the device's address then starts again to read, as a random read does, leaving the first byte to come. */
        startRead(address) {
            master.start();
            master.send(deviceAddress);
            master.send(address);
            master.start();
            master.send(deviceAddress | 1);
        },
        /** A random read of one byte, as MOS 5.10 makes, or of `count` bytes in sequence. */
        read(address, count = 1) {
            master.startRead(address);
            const bytes = Array.from({ length: count }, (_, index) => master.receive(index < count - 1));
            master.stop();
            return count === 1 ? bytes[0] : bytes;
        },
    };
    return master;
}
