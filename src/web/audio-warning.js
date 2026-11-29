import { AudioState } from "./audio-handler.js";
import { fadeIn, fadeOut, toggle } from "./dom-utils.js";

/**
 * The banner above the screen that shows what an AudioHandler reports through `onAudioState`: that the browser has
 * suspended the sound, or that there will be none. A press on it is the gesture that resumes the sound.
 */
export class AudioWarning {
    constructor(node, resume) {
        this.node = node;
        toggle(node, false);
        node.addEventListener("mousedown", resume);
    }

    show(state, reason) {
        const { node } = this;
        switch (state) {
            case AudioState.running:
                fadeOut(node);
                break;
            case AudioState.suspended:
                fadeIn(node);
                break;
            case AudioState.failed:
                node.textContent = `There will be no sound: the audio system could not be started (${reason}). Reloading the page may help.`;
                fadeIn(node);
                break;
            case AudioState.noWorklet:
                this.showNoWorklet();
                break;
            default:
                throw new Error(`Unknown audio state "${state}"`);
        }
    }

    showNoWorklet() {
        const { node } = this;
        const localhost = new URL(window.location);
        localhost.hostname = "localhost";
        node.classList.add("alert-dismissible");
        node.innerHTML = `No audio worklet API was found - there will be no audio.
            If you are running a local jsbeeb, you must either use a host of
            <a href="${localhost}">localhost</a>,
            or serve the content over <em>https</em>.
            <button type="button" class="btn-close" aria-label="Close"></button>`;
        const close = node.querySelector(".btn-close");
        close.addEventListener("mousedown", (event) => event.preventDefault());
        close.addEventListener("click", () => toggle(node, false));
        toggle(node, true);
    }
}
