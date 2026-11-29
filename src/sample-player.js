import { assetUrl, loadData } from "./loader.js";

/**
 * Base class for audio components that load and play back sample buffers
 * (e.g. disc drive noise, cassette relay clicks).
 *
 * Provides: gain node setup, sample loading, one-shot playback, and
 * gain-based mute/unmute.  Subclasses add domain-specific behaviour.
 */
export class SamplePlayer {
    constructor(context, destination, volume) {
        this.context = context;
        this.volume = volume;
        this.sounds = {};
        this.gain = context.createGain();
        this.gain.gain.value = volume;
        this.gain.connect(destination);
        // Prevent older Safari from GC-ing in-flight AudioBufferSourceNodes.
        this.playing = [];
        this.fades = new WeakMap();
    }

    /**
     * Load a map of {name: path under public/} into decoded AudioBuffers stored in this.sounds. A sound that
     * cannot be fetched or decoded is left out, and plays as silence.
     */
    async loadSounds(pathMap) {
        const failures = [];
        await Promise.all(
            Object.entries(pathMap).map(async ([name, path]) => {
                try {
                    const data = await loadData(assetUrl(path));
                    this.sounds[name] = await this.context.decodeAudioData(data.buffer);
                } catch (error) {
                    failures.push(`${path} (${error?.message ?? error})`);
                }
            }),
        );
        if (failures.length)
            console.warn(`These sounds will be silent, as they could not be loaded: ${failures.join(", ")}`);
    }

    /**
     * Fire-and-forget: play a buffer once, return its duration.
     */
    oneShot(sound) {
        this.startSound(sound);
        return sound?.duration ?? 0;
    }

    /**
     * Start `sound` at `when` on the audio clock (now if 0), `offset` seconds in, for
     * `duration` seconds (the rest of it if undefined), with `fadeSeconds` of fade at each
     * end so a cut into the middle of it does not click. Returns the source, or null when
     * the sound did not load or the context is not running.
     */
    startSound(sound, { when = 0, offset = 0, duration, fadeSeconds = 0 } = {}) {
        if (!sound || this.context.state !== "running") return null;
        const source = this.context.createBufferSource();
        source.buffer = sound;
        let into = this.gain;
        if (fadeSeconds > 0 && duration !== undefined) {
            const fade = this.context.createGain();
            const start = when || this.context.currentTime;
            fade.gain.setValueAtTime(0, start);
            fade.gain.linearRampToValueAtTime(1, start + fadeSeconds);
            fade.gain.setValueAtTime(1, start + duration - fadeSeconds);
            fade.gain.linearRampToValueAtTime(0, start + duration);
            fade.connect(this.gain);
            this.fades.set(source, fade);
            into = fade;
        }
        source.connect(into);
        source.onended = () => {
            this.playing = this.playing.filter((s) => s !== source);
            if (into !== this.gain) into.disconnect();
        };
        if (duration === undefined) source.start(when, offset);
        else source.start(when, offset, duration);
        this.playing.push(source);
        return source;
    }

    /**
     * Stop a sound started with a fade at `at`, fading it out over the `fadeSeconds` before, so
     * that cutting it short does not click either. A time already gone fades from now.
     */
    stopSound(source, at, fadeSeconds) {
        const from = Math.max(at - fadeSeconds, this.context.currentTime);
        const fade = this.fades.get(source);
        fade.gain.cancelScheduledValues(from);
        fade.gain.setValueAtTime(1, from);
        fade.gain.linearRampToValueAtTime(0, from + fadeSeconds);
        source.stop(from + fadeSeconds);
    }

    /**
     * Play a buffer, optionally looping.  Returns a Promise that resolves
     * with the source node (if looping) or when playback ends (if not), and rejects when the
     * context is not running. A sound that did not load resolves at once, with no source.
     */
    play(sound, loop) {
        if (this.context.state !== "running") return Promise.reject();
        if (!sound) return Promise.resolve(null);
        return new Promise((resolve) => {
            const source = this.context.createBufferSource();
            source.loop = !!loop;
            source.buffer = sound;
            source.connect(this.gain);
            source.onended = () => {
                this.playing = this.playing.filter((s) => s !== source);
                if (!source.loop) resolve();
            };
            source.start();
            this.playing.push(source);
            if (source.loop) resolve(source);
        });
    }

    mute() {
        this.gain.gain.value = 0;
    }

    unmute() {
        this.gain.gain.value = this.volume;
    }
}
