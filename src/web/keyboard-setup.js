import { Keyboard } from "./keyboard.js";
import { NoticeEvent } from "../notice.js";
import { keyCodes } from "../keymap.js";
import { Shortcuts } from "./shortcuts.js";
import { RunMode } from "./emulation-loop.js";

const PasteBoxId = "paste-text";
/** The eight accessibility switches, on the number keys. */
const SwitchKeys = ["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8"];

const NotTypedIntoInputs = ["checkbox", "radio", "range", "file", "color", "button", "submit", "reset", "image"];
const TypingTargets = [
    "textarea",
    "select",
    '[contenteditable]:not([contenteditable="false"])',
    `input:not(${NotTypedIntoInputs.map((type) => `[type="${type}"]`).join(", ")})`,
].join(", ");
const typingIntoField = () => !!document.activeElement?.matches(TypingTargets);
// Where keys are for the page, not the machine: the paste box, the media window's controls and panels' text fields.
const KeyboardSinks = `#${PasteBoxId}, #media-panel, .panel-field`;
// The media window's own shortcuts have to answer from inside it, or it cannot be re-aimed from
// the keyboard at all. The paste box keeps every key, because on a Mac Alt is Option and types
// an accented character rather than nothing.
const ShortcutSinks = `#${PasteBoxId}`;
const inKeyboardSink = () => !!document.activeElement?.closest(KeyboardSinks);

/** A pause's own keys, beneath any panel's; see panel-keys.js for the shape. */
export const PauseKeys = [
    { combo: "g", key: "g", run: "go", description: "Resume" },
    { combo: "n", key: "n", run: "step", description: "Run one frame" },
];

// Chrome resets the input method when focus moves into a text field and out again.
function resetInputMethodThrough(textField) {
    const focused = document.activeElement;
    textField.focus({ preventScroll: true });
    textField.blur();
    focused?.focus({ preventScroll: true, focusVisible: false });
}

/**
 * Builds the emulated keyboard and wires the browser's shortcuts around it,
 * exposing it as `keyboard` for whoever needs the machine's keys.
 */
export class KeyboardSetup {
    /**
     * @param {object} opts
     * @param {object} opts.actions what each shortcut does, supplied late-bound:
     *   toggleFast, openRewind, openPrinter, openMedia, paste, onAnyKeyDown
     * @param {import("./accessibility-switches.js").AccessibilitySwitches} opts.accessibilitySwitches
     * @param {import("./emulation-loop.js").EmulationLoop} opts.loop
     * @param {import("./debug.js").Debugger} opts.dbgr
     * @param {import("./panel-keys.js").PanelKeys} opts.keys the panels' keys, answered while the machine is stopped
     * @param {EventTarget} opts.target where the machine's keys and pastes are listened for; an element lets go of
     *   every key when focus leaves it, other than through the IME reset field
     * @param {HTMLElement} [opts.imeResetField] a hidden text field, anywhere on the page, that focus passes through
     *   to drop a dead key the input method holds
     * @param {(notice: { message: string, title: string, quietKey?: string }) => void} opts.onNotice
     */
    constructor({
        actions,
        accessibilitySwitches,
        processor,
        loop,
        dbgr,
        keys,
        keyLayout,
        target,
        imeResetField,
        onNotice,
    }) {
        this.loop = loop;
        this.resettingInputMethod = false;
        this.keys = keys;
        keys.register({
            table: PauseKeys,
            actions: { go: () => loop.go(), step: () => loop.step() },
            isLive: () => loop.mode === RunMode.paused,
            panel: null,
        });
        const keyboard = (this.keyboard = new Keyboard({
            processor,
            inputEnabledFunction: inKeyboardSink,
            shortcutsBlockedFunction: () => !!document.activeElement?.closest(ShortcutSinks),
            runningFunction: () => loop.isRunning(),
            resetInputMethodFunction: imeResetField ? () => this.resetInputMethod(imeResetField) : undefined,
            keyLayout,
        }));
        keyboard.addEventListener(NoticeEvent.type, onNotice);

        const runners = {
            toggleDebugger: () => dbgr.toggleDebugger(),
            toggleDebugPanels: () => dbgr.togglePanels(),
            togglePause: () => (loop.isRunning() ? loop.stop(false) : loop.go()),
            toggleFast: () => actions.toggleFast(),
            openPrinter: () => actions.openPrinter(),
            openRewind: () => actions.openRewind(),
            openMediaDrive: (shift) => actions.openMedia(shift ? 1 : 0),
            openMediaTape: () => actions.openMedia("tape"),
        };
        for (const shortcut of Shortcuts) {
            if (!shortcut.key) continue;
            const run = runners[shortcut.run];
            keyboard.registerAltKeyHandler(keyCodes[shortcut.key], (down, _code, shift) => {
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
        listen("keypress", (evt) => this.keyPress(evt));
        listen("keyup", (evt) => keyboard.keyUp(evt));
        listen("paste", (evt) => {
            if (document.activeElement?.id !== PasteBoxId && typingIntoField()) return;
            const text = evt.clipboardData?.getData("text/plain");
            if (text) actions.paste(text);
        });
        // The document's keys are let go when the window loses focus, by the page (page-actions.js).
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
    }

    /**
     * While the machine is stopped, the panels' keys, and a pause's, are the characters they print, not positions.
     * While it runs every key is the machine's.
     */
    keyPress(evt) {
        if (inKeyboardSink() || typingIntoField()) return;
        const { mode } = this.loop;
        if (mode !== RunMode.paused && mode !== RunMode.debugging) return;
        if (this.keys.press(evt.key)) evt.preventDefault();
    }
}
