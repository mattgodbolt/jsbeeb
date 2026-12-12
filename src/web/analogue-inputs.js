import { GamepadSource } from "../gamepad-source.js";
import { MicrophoneInput } from "./microphone-input.js";
import { MouseJoystickSource } from "../mouse-joystick-source.js";
import { AmxMouseInput } from "./amx-mouse-input.js";
import { clearFocusForKeys, keysOnPage } from "./keyboard-setup.js";
import { calculateMouseCoordinates } from "../mouse-coordinates.js";

const AdcChannelCount = 4;

export const MicrophoneState = Object.freeze({
    requesting: "requesting",
    connected: "connected",
    failed: "failed",
    noChannel: "noChannel",
});

/** How turning the microphone on went; on `failed` and `noChannel` it is off again, and `reason` says why it failed. */
export class MicrophoneEvent extends Event {
    static type = "microphone";

    constructor({ state, reason }) {
        super(MicrophoneEvent.type);
        /** @type {string} */
        this.state = state;
        /** @type {string | undefined} */
        this.reason = reason;
    }
}

/**
 * A left click (`mousedown`) or right click (`contextmenu`) on the screen, at `x` and `y` 0 to 1 across and down it,
 * offered before the machine or the browser has it; a listener that calls `preventDefault()` takes it.
 */
export class ScreenClickEvent extends Event {
    static type = "screen-click";

    constructor({ x, y, mouseEvent }) {
        super(ScreenClickEvent.type, { cancelable: true });
        /** @type {number} */
        this.x = x;
        /** @type {number} */
        this.y = y;
        /** @type {MouseEvent} */
        this.mouseEvent = mouseEvent;
    }
}

/**
 * What feeds the analogue port, the touchscreen and the AMX mouse: the gamepad,
 * the mouse acting as a joystick, and the microphone, with the mouse on the
 * monitor routed to whichever of them wants it.
 */
export class AnalogueInputs extends EventTarget {
    /**
     * @param {object} options
     * @param {object} options.processor - the machine whose ADC and touchscreen the inputs feed
     * @param {HTMLCanvasElement} options.screenCanvas - the screen, which mouse positions are measured across
     * @param {(point: {x: number, y: number}) => {x: number, y: number}} [options.uncroppedPoint] - as Display's
     * @param {HTMLElement} options.monitor - the element whose mouse events reach the machine, the screen or around it
     * @param {HTMLElement | Document} options.keyTarget - where keys are listened for. Given the document or the body,
     *   every mouse event on the monitor blurs any focused field; given another element, a press focuses it and blurs
     *   whatever outside it holds focus
     * @param {() => Gamepad[]} options.getGamepads
     * @param {object} options.audioHandler - woken by any mouse event on the monitor
     * @param {(notice: { message: string, title: string }) => void} options.onNotice
     * @param {(state: string, reason?: string) => void} options.onMicrophone - told how turning the microphone on went,
     *   a MicrophoneState
     */
    constructor({
        processor,
        screenCanvas,
        uncroppedPoint = (point) => point,
        monitor,
        keyTarget,
        getGamepads,
        audioHandler,
        onNotice,
        onMicrophone,
    }) {
        super();
        this.processor = processor;
        this.onNotice = onNotice;
        this.onMicrophone = onMicrophone;
        this.mouseJoystick = false;
        this.microphoneChannel = undefined;

        this.gamepadSource = new GamepadSource(getGamepads);
        // Create MicrophoneInput but don't enable by default
        this.microphoneInput = new MicrophoneInput();
        this.microphoneInput.setErrorCallback((message) => {
            onNotice({ message: `${message} The microphone channel has been turned off.`, title: "Microphone" });
        });

        // Create MouseJoystickSource but don't enable by default
        this.mouseJoystickSource = new MouseJoystickSource(screenCanvas);

        this.listeners = new AbortController();
        const { signal } = this.listeners;
        const amxMouseInput = (this.amxMouseInput =
            processor.amxMouse &&
            new AmxMouseInput({ mouse: processor.amxMouse, target: monitor, screenCanvas, uncroppedPoint }));
        const screenPoint = (evt) => calculateMouseCoordinates(evt, screenCanvas.getBoundingClientRect());
        const taken = (mouseEvent, { x, y }) => !this.dispatchEvent(new ScreenClickEvent({ x, y, mouseEvent }));
        const keysAreOnPage = keysOnPage(keyTarget);
        const onCubMouseEvent = (evt) => {
            audioHandler.tryResume();
            const { x, y } = screenPoint(evt);
            // Preventing a mousedown's default also stops the browser moving focus into a cross-site frame.
            if (evt.type === "mousedown") {
                window.focus();
                if (!keysAreOnPage) keyTarget.focus({ preventScroll: true, focusVisible: false });
            }
            if (evt.type === "mousedown" || keysAreOnPage) clearFocusForKeys(keyTarget);
            evt.preventDefault();
            if (evt.type === "mousedown" && evt.button === 0 && taken(evt, { x, y })) return;
            amxMouseInput?.onMouseEvent(evt);

            // Handle touchscreen
            if (processor.touchScreen) {
                const touched = uncroppedPoint({ x, y });
                processor.touchScreen.onMouse(touched.x, touched.y, evt.buttons);
            }

            // Handle mouse joystick if enabled
            if (this.mouseJoystick && this.mouseJoystickSource.isEnabled()) {
                // Use the API methods instead of direct manipulation
                this.mouseJoystickSource.onMouseMove(x, y);

                // Handle button events
                if (evt.type === "mousedown" && evt.button === 0) {
                    this.mouseJoystickSource.onMouseDown(0);
                } else if (evt.type === "mouseup" && evt.button === 0) {
                    this.mouseJoystickSource.onMouseUp(0);
                }
            }
        };
        for (const eventType of ["mousemove", "mousedown", "mouseup"]) {
            monitor.addEventListener(eventType, onCubMouseEvent, { signal });
        }
        monitor.addEventListener(
            "contextmenu",
            (evt) => {
                if (taken(evt, screenPoint(evt))) evt.preventDefault();
            },
            { signal },
        );
    }

    /** Lets go of the page and the microphone. */
    dispose() {
        this.listeners.abort();
        this.amxMouseInput?.dispose();
        this.microphoneInput.dispose();
    }

    /** Gives the analogue channels to the mouse joystick (0 and 1) and the microphone (its channel, if any). */
    updateAdcSources(mouseJoystickEnabled, microphoneChannel) {
        const { processor } = this;
        // The settings stay as they are for the next machine that has an ADC.
        if (!processor.model.hasAdc) [mouseJoystickEnabled, microphoneChannel] = [false, undefined];
        const sources = Array(AdcChannelCount).fill(this.gamepadSource);
        if (mouseJoystickEnabled) sources[0] = sources[1] = this.mouseJoystickSource;
        const microphoneChannelExists =
            Number.isInteger(microphoneChannel) && microphoneChannel >= 0 && microphoneChannel < AdcChannelCount;
        if (microphoneChannelExists) sources[microphoneChannel] = this.microphoneInput;
        this.mouseJoystick = mouseJoystickEnabled;
        this.microphoneChannel = microphoneChannelExists ? microphoneChannel : undefined;

        processor.adconverter.setChannelSources(sources);
        this.mouseJoystickSource.setVia(mouseJoystickEnabled ? processor.sysvia : null);

        if (microphoneChannel !== undefined && !microphoneChannelExists) {
            this.onNotice({
                message:
                    `There is no analogue channel ${microphoneChannel}; channels are 0 to 3. ` +
                    `The microphone channel has been turned off.`,
                title: "Microphone",
            });
            this.onMicrophone(MicrophoneState.noChannel);
        }
    }

    async ensureMicrophoneRunning() {
        const { microphoneInput } = this;
        if (microphoneInput.audioContext && microphoneInput.audioContext.state !== "running") {
            try {
                await microphoneInput.audioContext.resume();
                console.log("Microphone: Audio context resumed, new state:", microphoneInput.audioContext.state);
            } catch (err) {
                console.error("Microphone: Error resuming audio context:", err);
                return false;
            }
        }
        return true;
    }

    async setupMicrophone() {
        // The channel can have been turned off between the request and now.
        if (this.microphoneChannel === undefined) return;
        this.onMicrophone(MicrophoneState.requesting);

        // Try to initialise the microphone
        const { disposeCount } = this.microphoneInput;
        const success = await this.microphoneInput.initialise();
        // Turned off while waiting; any later setup owns what is reported.
        if (this.microphoneInput.disposeCount !== disposeCount) return;
        if (success) {
            // Note: Channel assignment is handled by updateAdcSources()
            this.onMicrophone(MicrophoneState.connected);
            await this.ensureMicrophoneRunning();

            // Try starting audio context from user gesture
            const tryAgain = async () => {
                if (await this.ensureMicrophoneRunning()) document.removeEventListener("click", tryAgain);
            };
            document.addEventListener("click", tryAgain, { signal: this.listeners.signal });
        } else {
            const reason = this.microphoneInput.getErrorMessage() || "Unknown error";
            this.updateAdcSources(this.mouseJoystick, undefined);
            this.onMicrophone(MicrophoneState.failed, reason);
        }
    }
}
