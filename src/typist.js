import { BBC } from "./keymap.js";

const RepeatedKeyGapMs = 30;
const StoppedPollMs = 100;

// Delays are counted in the scheduler's peripheral cycles, so they stay in emulated time whatever the CPU multiplier
// is. A hook between instructions makes the key change, and is attached only while there is text to type, so only
// a paste leaves the CPU's fast path.
function instructionTimer(processor, deliver) {
    let dueEpoch = null;
    let hook = null;
    let loadsAtStart = 0;
    const timer = {
        start(ms) {
            loadsAtStart = processor.resetsAndLoads;
            dueEpoch = processor.scheduler.epoch + (ms * processor.peripheralCyclesPerSecond) / 1000;
            hook ??= processor.debugInstruction.add(() => {
                if (timer.stranded() || processor.scheduler.epoch >= dueEpoch) {
                    dueEpoch = null;
                    deliver();
                    if (dueEpoch === null) timer.cancel();
                }
                return false;
            });
        },
        cancel() {
            dueEpoch = null;
            hook?.remove();
            hook = null;
        },
        running: () => dueEpoch !== null,
        stranded: () => processor.resetsAndLoads !== loadsAtStart,
    };
    return timer;
}

// Keys typed while the machine is stopped would all go in at the cycle it starts again, so a delay that comes due
// with the machine stopped starts again once it runs.
function wallClockTimer(callback, isRunning) {
    let timeout = null;
    const fire = () => {
        timeout = null;
        callback();
    };
    const waitForMachine = (ms) => {
        timeout = setTimeout(() => (isRunning() ? timer.start(ms) : waitForMachine(ms)), StoppedPollMs);
    };
    const timer = {
        start(ms) {
            timeout = setTimeout(() => (isRunning() ? fire() : waitForMachine(ms)), ms);
        },
        cancel() {
            clearTimeout(timeout);
            timeout = null;
        },
        running: () => timeout !== null,
        stranded: () => false,
    };
    return timer;
}

/**
 * The keyboard as the typist drives it, with each key pressed and released through `input` (a Keyboard's) instead
 * of in the matrix. Nothing is disabled: the machine's keys are not this page's to take.
 */
function keysThrough(input, keyInterface) {
    const held = new Map();
    return {
        get capsLockLight() {
            return keyInterface.capsLockLight;
        },
        get shiftLockLight() {
            return keyInterface.shiftLockLight;
        },
        keyToggleRaw(key) {
            const name = key.join();
            const down = !held.has(name);
            if (down) held.set(name, key);
            else held.delete(name);
            input.keyRaw(key, down);
        },
        disableKeyboard() {},
        enableKeyboard() {
            for (const key of held.values()) input.keyRaw(key, false);
            held.clear();
        },
    };
}

/**
 * Types a key sequence into the keyboard, one key per tick. An entry is one of the model's raw keys, or a number
 * of milliseconds to wait. SHIFT toggles and stays held; any other key is pressed on one tick and released on the
 * next.
 */
export class Typist {
    /**
     * @param {object} processor
     * @param {{input: object, isRunning: function(): boolean}} [through] an input, as `Keyboard.setInput` takes, to
     *   press the keys through one by one as someone typing would, timed by the wall clock while `isRunning` says
     *   the machine runs; without one they go straight into the matrix, between the processor's instructions
     */
    constructor(processor, through) {
        this.processor = processor;
        this.keyInterface = through
            ? keysThrough(through.input, processor.keyboardInterface)
            : processor.keyboardInterface;
        this._shiftKey = processor.model.keys.SHIFT;
        this._keys = [];
        this._lastKey = undefined;
        this._typed = null;
        const deliver = () => this._deliver();
        this._timer = through ? wallClockTimer(deliver, through.isRunning) : instructionTimer(processor, deliver);
    }

    /**
     * @param {Array} keys raw keys and millisecond delays, consumed as they are sent
     * @param {boolean} checkCapsAndShiftLocks bracket the keys with a lock toggle when
     *   the machine's lock lights say the letters would come out in the wrong case
     * @returns {Promise<void>} resolves once the last key is up; rejects with an `AbortError` if the typing is
     *   cancelled or overtaken by another `type`. Typing between instructions is also abandoned, and rejects, when
     *   a reset or a restore strands it; typing the wall clock times carries on through them. A caller that does not
     *   await the promise hears nothing either way.
     */
    type(keys, checkCapsAndShiftLocks) {
        if (this.isTyping) this._abandonWith("overtaken by more typing");
        this.keyInterface.disableKeyboard();

        if (checkCapsAndShiftLocks) {
            let toggleKey = null;
            if (!this.keyInterface.capsLockLight) toggleKey = BBC.CAPSLOCK;
            else if (this.keyInterface.shiftLockLight) toggleKey = BBC.SHIFTLOCK;
            if (toggleKey) {
                keys.unshift(toggleKey);
                keys.push(toggleKey);
            }
        }

        this._keys = keys;
        this._lastKey = undefined;
        const typed = new Promise((resolve, reject) => (this._typed = { resolve, reject }));
        typed.catch(() => {});
        // The first press gets the release gap too, as the key before it may have gone up just now.
        this._timer.start(this.processor.model.pasteReleaseGapMs);
        return typed;
    }

    cancel() {
        if (this.isTyping) this._abandonWith("cancelled");
    }

    _abandonWith(why) {
        // A restored machine has its own keys, so one the typist pressed before is not down in it.
        if (!this._timer.stranded()) this._releaseLastKey();
        this._abandon(why);
    }

    _abandon(why) {
        this._timer.cancel();
        this._lastKey = undefined;
        this._keys = [];
        this.keyInterface.enableKeyboard();
        this._typed.reject(new DOMException(`Typing ${why}`, "AbortError"));
        this._typed = null;
    }

    get isTyping() {
        return this._keys.length > 0 || this._timer.running();
    }

    _releaseLastKey() {
        if (this._lastKey && this._lastKey !== this._shiftKey) this.keyInterface.keyToggleRaw(this._lastKey);
    }

    _deliver() {
        if (this._timer.stranded()) return this._abandon("stranded by a reset or a restore");
        this._releaseLastKey();

        if (this._keys.length === 0) {
            this._lastKey = undefined;
            this.keyInterface.enableKeyboard();
            this._typed.resolve();
            this._typed = null;
            return;
        }

        const releaseGapMs = this.processor.model.pasteReleaseGapMs;
        if (this._lastKey && this._lastKey !== this._shiftKey && releaseGapMs) {
            this._lastKey = undefined;
            this._timer.start(releaseGapMs);
            return;
        }

        const key = this._keys[0];
        const repeated = this._lastKey === key;
        this._lastKey = key;
        if (repeated) {
            this._lastKey = undefined;
            this._timer.start(RepeatedKeyGapMs);
            return;
        }

        let delayMs = this.processor.model.pasteKeyDelayMs;
        if (typeof key === "number") {
            delayMs = key;
            this._lastKey = undefined;
        } else {
            this.keyInterface.keyToggleRaw(key);
        }

        this._keys.shift();
        this._timer.start(delayMs);
    }
}
