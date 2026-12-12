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
 * The pointer lock on one element, shared by every machine whose screen is that element. A click there reaches all of
 * them, but the browser is asked only once: a second request would fail while the first succeeded, and
 * pointerlockerror does not say which request it is for.
 */
class ElementLock {
    static _byElement = new WeakMap();

    static on(element) {
        if (!this._byElement.has(element)) this._byElement.set(element, new ElementLock(element));
        return this._byElement.get(element);
    }

    constructor(element) {
        this._element = element;
        this._request = null;
        /** Those that asked for the lock and have not let it go. */
        this._users = new Set();
    }

    get held() {
        return this._element.ownerDocument.pointerLockElement === this._element;
    }

    /** Asks for the lock for `user`, joining any request already waiting. Rejects if the browser refuses. */
    request(user) {
        this._users.add(user);
        this._request ??= this._ask().then(
            () => {
                this._request = null;
                this._exitIfUnused();
            },
            (error) => {
                this._request = null;
                this._users.clear();
                throw error;
            },
        );
        return this._request;
    }

    /** Lets go for `user`, which unlocks the pointer if nobody else who asked still wants it. */
    release(user) {
        if (this._users.delete(user)) this._exitIfUnused();
    }

    /**
     * Call when the browser has unlocked the pointer: `user` has no lock to let go of any more, unless it has already
     * asked for another.
     */
    lost(user) {
        if (!this._request) this._users.delete(user);
    }

    _exitIfUnused() {
        if (!this._users.size && this.held) this._element.ownerDocument.exitPointerLock();
    }

    async _ask() {
        const answer = this._element.requestPointerLock();
        if (answer) return answer;
        // Firefox, and Safari before 18.4, return no promise and answer with an event.
        return new Promise((resolve, reject) => {
            const document = this._element.ownerDocument;
            const answered = new AbortController();
            const { signal } = answered;
            const onChange = () => {
                if (!this.held) {
                    // The lock may have come and gone before this event, so let the next click ask again.
                    this._request = null;
                    return;
                }
                answered.abort();
                resolve();
            };
            const onError = () => {
                answered.abort();
                reject(new Error("The browser refused the pointer lock"));
            };
            document.addEventListener("pointerlockchange", onChange, { signal });
            document.addEventListener("pointerlockerror", onError, { signal });
        });
    }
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
        this.lock = ElementLock.on(target);
        const document = target.ownerDocument;
        this.listeners = new AbortController();
        const { signal } = this.listeners;
        target.addEventListener("contextmenu", (evt) => evt.preventDefault(), { signal });
        document.addEventListener(
            "pointerlockchange",
            () => {
                if (this.lock.held) {
                    this.lockRefused = false;
                } else {
                    this.lock.lost(this);
                    this.mouse.setButtons(0);
                }
            },
            { signal },
        );
    }

    dispose() {
        this.listeners.abort();
        this.lock.release(this);
    }

    /** @param {MouseEvent} evt a mousemove, mousedown or mouseup on `target` */
    onMouseEvent(evt) {
        if (evt.type === "mousemove") {
            this._move(evt.movementX, evt.movementY);
            return;
        }
        if (evt.type === "mousedown" && !this.lock.held) {
            const pressesToo = this.lockRefused;
            if (evt.button === 0) this._lock();
            if (!pressesToo) return;
        }
        this.mouse.setButtons(amxButtonsOf(evt.buttons));
    }

    _lock() {
        if (!this.target.requestPointerLock) return;
        this.lock.request(this).catch(() => {
            this.lockRefused = true;
        });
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
