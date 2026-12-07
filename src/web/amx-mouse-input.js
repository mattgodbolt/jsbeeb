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
     */
    constructor({ mouse, target, screenCanvas }) {
        this.mouse = mouse;
        this.target = target;
        this.screenCanvas = screenCanvas;
        this.remainderX = 0;
        this.remainderY = 0;
        this.lockRefused = !target.requestPointerLock;
        // Another machine on the same element sees the same lock, which is not this one's to let go.
        this.askedForLock = false;
        const document = target.ownerDocument;
        this.listeners = new AbortController();
        const { signal } = this.listeners;
        target.addEventListener("contextmenu", (evt) => evt.preventDefault(), { signal });
        // pointerlockerror reaches every listener on the page, so one while this target holds the lock was another's.
        document.addEventListener(
            "pointerlockerror",
            () => {
                if (!this.locked) this._refused();
            },
            { signal },
        );
        document.addEventListener(
            "pointerlockchange",
            () => {
                if (this.locked) {
                    this.lockRefused = false;
                } else {
                    this.askedForLock = false;
                    this.mouse.setButtons(0);
                }
            },
            { signal },
        );
    }

    dispose() {
        this.listeners.abort();
        if (this.askedForLock && this.locked) this.target.ownerDocument.exitPointerLock();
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
        this.askedForLock = true;
        // Older browsers return nothing and report a refusal as pointerlockerror; newer ones reject as well.
        this.target.requestPointerLock?.()?.catch(() => this._refused());
    }

    _refused() {
        this.lockRefused = true;
        this.askedForLock = false;
    }

    _move(movementX, movementY) {
        const { width } = this.screenCanvas.getBoundingClientRect();
        if (!width) return;
        const stepsPerPixel = StepsAcrossScreen / width;
        const x = this.remainderX + movementX * stepsPerPixel;
        const y = this.remainderY - movementY * stepsPerPixel;
        const dx = Math.trunc(x);
        const dy = Math.trunc(y);
        this.remainderX = x - dx;
        this.remainderY = y - dy;
        if (dx || dy) this.mouse.move(dx, dy);
    }
}
