import { AmxButtons } from "../amx-mouse.js";

const CanvasPixelsAcross = 896;
const PicturePixelsAcross = 640;
const PictureGraphicsUnitsAcross = 1280;
// One step to a graphics unit: J.G. Harston's driver moves its pointer four units for each count, which is four steps.
// The pointer then keeps up with the host's.
const StepsAcrossScreen = (PictureGraphicsUnitsAcross * CanvasPixelsAcross) / PicturePixelsAcross;

/** @returns {number} the AmxButtons a MouseEvent's `buttons` holds: primary 1, secondary 2, auxiliary 4. */
function amxButtonsOf(domButtons) {
    return (
        (domButtons & 1 ? AmxButtons.left : 0) |
        (domButtons & 4 ? AmxButtons.middle : 0) |
        (domButtons & 2 ? AmxButtons.right : 0)
    );
}

/**
 * For each element, the undisposed machines that have asked to lock the pointer to it. A click on a screen that
 * machines share makes each of them ask, and the browser's events do not say whose request they answer, so a lock on
 * the element belongs to all of them, and is let go when the last is disposed.
 * @type {WeakMap<HTMLElement, Set<AmxMouseInput>>}
 */
const lockAskers = new WeakMap();

/**
 * The host's mouse driving the AMX mouse by how far it moves over the screen, not where it is, locked or not. A left
 * click on the screen locks the pointer to it, so the host's pointer never runs out of screen, and that click presses
 * nothing. Where the browser refuses the lock, or has none (as on phones), every click presses its button, and a left
 * click asks again. The buttons go up as the lock is let go, as the host's button may then come up anywhere.
 */
export class AmxMouseInput {
    /**
     * @param {object} options
     * @param {import("../amx-mouse.js").AmxMouse} options.mouse
     * @param {HTMLElement} options.target - the element the pointer locks to, whose mouse events these are
     * @param {HTMLCanvasElement} options.screenCanvas - the screen, which movements are measured across
     * @param {(point: {x: number, y: number}) => {x: number, y: number}} [options.uncroppedPoint] - as Display's
     */
    constructor({ mouse, target, screenCanvas, uncroppedPoint = (point) => point }) {
        this.mouse = mouse;
        this.target = target;
        this.screenCanvas = screenCanvas;
        this.uncroppedPoint = uncroppedPoint;
        this.remainderX = 0;
        this.remainderY = 0;
        this.lockRefused = !target.requestPointerLock;
        this.awaitingLock = false;
        const document = target.ownerDocument;
        this.listeners = new AbortController();
        const { signal } = this.listeners;
        target.addEventListener("contextmenu", (evt) => evt.preventDefault(), { signal });
        document.addEventListener(
            "pointerlockchange",
            () => {
                if (this.locked) {
                    this.awaitingLock = false;
                    this.lockRefused = false;
                } else {
                    this.mouse.setButtons(0);
                }
            },
            { signal },
        );
        document.addEventListener("pointerlockerror", () => this._refused(), { signal });
    }

    dispose() {
        this.listeners.abort();
        if (!lockAskers.get(this.target)?.delete(this)) return;
        this._exitUnusedLock();
        if (!this.awaitingLock) return;
        const document = this.target.ownerDocument;
        const answered = new AbortController();
        const { signal } = answered;
        const onChange = () => {
            if (!this.locked) return;
            answered.abort();
            this._exitUnusedLock();
        };
        document.addEventListener("pointerlockchange", onChange, { signal });
        document.addEventListener("pointerlockerror", () => answered.abort(), { signal });
    }

    _exitUnusedLock() {
        if (this.locked && !lockAskers.get(this.target).size) this.target.ownerDocument.exitPointerLock();
    }

    get locked() {
        return this.target.ownerDocument.pointerLockElement === this.target;
    }

    /** @param {MouseEvent} evt a mousemove, mousedown or mouseup on `target` */
    onMouseEvent(evt) {
        if (evt.type === "mousemove") {
            this._move(evt.movementX, evt.movementY);
            return;
        }
        if (evt.type === "mousedown" && !this.locked) {
            const pressesToo = this.lockRefused;
            if (evt.button === 0) this._lock();
            if (!pressesToo) return;
        }
        this.mouse.setButtons(amxButtonsOf(evt.buttons));
    }

    _lock() {
        if (!this.target.requestPointerLock) return;
        if (!lockAskers.has(this.target)) lockAskers.set(this.target, new Set());
        lockAskers.get(this.target).add(this);
        this.awaitingLock = true;
        // Chrome, and Safari from 18.4, return a promise, which unlike the events is for this request alone.
        this.target.requestPointerLock()?.then(
            () => this._exitUnusedLock(),
            () => this._refused(),
        );
    }

    _refused() {
        // The event may be for another element's request, or for another machine's when this one's was granted.
        if (!this.awaitingLock) return;
        this.awaitingLock = false;
        this.lockRefused = true;
    }

    _move(movementX, movementY) {
        const { width } = this.screenCanvas.getBoundingClientRect();
        if (!width) return;
        const shown = this.uncroppedPoint({ x: 1, y: 0 }).x - this.uncroppedPoint({ x: 0, y: 0 }).x;
        const stepsPerPixel = (StepsAcrossScreen * shown) / width;
        const x = this.remainderX + movementX * stepsPerPixel;
        const y = this.remainderY - movementY * stepsPerPixel;
        const dx = Math.trunc(x);
        const dy = Math.trunc(y);
        this.remainderX = x - dx;
        this.remainderY = y - dy;
        if (dx || dy) this.mouse.move(dx, dy);
    }
}
