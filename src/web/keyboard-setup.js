import { Keyboard } from "./keyboard.js";
import { NoticeEvent } from "../notice.js";
import { keyCodes } from "../keymap.js";

/** The eight accessibility switches, on the number keys. */
const SwitchKeys = ["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8"];

const NotTypedIntoInputs = ["checkbox", "radio", "range", "file", "color", "button", "submit", "reset", "image"];
/** The fields a person types into, whose keys and pastes are theirs and not the machine's. */
const TypingFields = [
    "textarea",
    "select",
    '[contenteditable]:not([contenteditable="false"])',
    `input:not(${NotTypedIntoInputs.map((type) => `[type="${type}"]`).join(", ")})`,
].join(", ");
export const typingIntoField = () => !!document.activeElement?.matches(TypingFields);
const focusIsIn = (selector) => !!document.activeElement?.closest(selector);

/** Whether the keys are listened for on the page as a whole rather than on one element of it. */
export const keysOnPage = (keyTarget) => keyTarget === document || keyTarget === document.body;

/** Takes focus from whatever outside `keyTarget` has it, so that the keys go to the machine. */
export function clearFocusForKeys(keyTarget) {
    const focused = document.activeElement;
    if (focused && focused !== document.body && (keysOnPage(keyTarget) || !keyTarget.contains(focused))) focused.blur();
}

// Chrome resets the input method when focus moves into a text field and out again.
function resetInputMethodThrough(textField) {
    const focused = document.activeElement;
    textField.focus({ preventScroll: true });
    textField.blur();
    focused?.focus({ preventScroll: true, focusVisible: false });
}

/**
 * Builds the emulated keyboard and wires the page's shortcuts and the accessibility switches around it,
 * exposing it as `keyboard` for whoever needs the machine's keys.
 */
export class KeyboardSetup {
    /**
     * @param {object} opts
     * @param {{ paste: (text: string) => void, onAnyKeyDown: () => void }} opts.actions
     * @param {{ key: string, run: (shift: boolean) => void }[]} [opts.shortcuts] each run on Alt and its `key`, a
     *   name in keyCodes, as the key goes down
     * @param {import("./accessibility-switches.js").AccessibilitySwitches} opts.accessibilitySwitches
     * @param {import("./emulation-loop.js").EmulationLoop} opts.loop
     * @param {EventTarget} opts.target where the machine's keys and pastes are listened for; an element lets go of
     *   every key when focus leaves it, other than through the IME reset field
     * @param {HTMLElement} [opts.imeResetField] a hidden text field, anywhere on the page, that focus passes through
     *   to drop a dead key the input method holds
     * @param {string} [opts.keepKeys] a selector: focus in an element it matches leaves the keys to the page
     * @param {string} [opts.keepShortcuts] a selector: focus in an element it matches stops the shortcuts running
     * @param {(notice: { message: string, title: string, quietKey?: string }) => void} opts.onNotice
     */
    constructor({
        actions,
        accessibilitySwitches,
        processor,
        loop,
        keyLayout,
        target,
        imeResetField,
        keepKeys = TypingFields,
        keepShortcuts = TypingFields,
        shortcuts = [],
        onNotice,
    }) {
        this.resettingInputMethod = false;
        const keyboard = (this.keyboard = new Keyboard({
            processor,
            inputEnabledFunction: () => focusIsIn(keepKeys),
            shortcutsBlockedFunction: () => focusIsIn(keepShortcuts),
            runningFunction: () => loop.isRunning(),
            resetInputMethodFunction: imeResetField ? () => this.resetInputMethod(imeResetField) : undefined,
            keyLayout,
        }));
        keyboard.addEventListener(NoticeEvent.type, onNotice);

        for (const { key, run } of shortcuts) {
            const code = keyCodes[key];
            if (code === undefined) throw new Error(`Unknown shortcut key: ${key}`);
            keyboard.registerAltKeyHandler(code, (down, _code, shift) => {
                if (down) run(shift);
            });
        }

        // Alt means the underlying key is never forwarded to the BBC Micro (keyboard.js bails
        // out early when a handler fires), so typing numbers works normally.
        const handleSwitch = (index) => (down) => accessibilitySwitches.setSwitch(index, down);
        SwitchKeys.forEach((name, index) => keyboard.registerAltKeyHandler(keyCodes[name], handleSwitch(index)));

        this.listeners = new AbortController();
        const listen = (type, handler) => target.addEventListener(type, handler, { signal: this.listeners.signal });
        listen("keydown", (evt) => {
            actions.onAnyKeyDown();
            keyboard.keyDown(evt);
        });
        listen("keyup", (evt) => keyboard.keyUp(evt));
        listen("paste", (evt) => {
            if (typingIntoField()) return;
            const text = evt.clipboardData?.getData("text/plain");
            if (text) actions.paste(text);
        });
        if (target instanceof Element)
            listen("focusout", (evt) => {
                if (!this.resettingInputMethod && !target.contains(evt.relatedTarget)) keyboard.clearKeys();
            });
    }

    resetInputMethod(textField) {
        this.resettingInputMethod = true;
        resetInputMethodThrough(textField);
        this.resettingInputMethod = false;
    }

    dispose() {
        this.listeners.abort();
        this.keyboard.cancelPaste();
        this.keyboard.clearKeys();
    }
}
