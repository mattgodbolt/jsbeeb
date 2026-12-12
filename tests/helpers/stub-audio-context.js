import { vi } from "vitest";

/** A running AudioContext with just the nodes SamplePlayer makes, every node method a spy. */
export function stubAudioContext() {
    return {
        state: "running",
        currentTime: 0,
        createGain: () => ({
            gain: {
                value: 1,
                setValueAtTime: vi.fn(),
                linearRampToValueAtTime: vi.fn(),
                cancelScheduledValues: vi.fn(),
            },
            connect: vi.fn(),
            disconnect: vi.fn(),
        }),
        createBufferSource: () => ({
            buffer: null,
            loop: false,
            onended: null,
            connect: vi.fn(),
            start: vi.fn(),
            stop: vi.fn(),
        }),
    };
}

/**
 * Stubs Web Audio with contexts that decode only RIFF and ID3 data, and worklet nodes that keep what is posted to
 * them. `addModule` stands in for each context's worklet's; without `hasWorklet` there is no worklet API at all.
 * Contexts start in `state`, as browser contexts do before a click allows them to run.
 * @returns {{ contexts: object[], worklets: object[] }} every context and worklet node made from here on
 */
export function stubWebAudio({ hasWorklet = true, addModule = async () => {}, state = "running" } = {}) {
    const contexts = [];
    const worklets = [];
    vi.stubGlobal(
        "AudioContext",
        class {
            constructor(options) {
                const events = new EventTarget();
                const context = {
                    ...stubAudioContext(),
                    state,
                    addEventListener: (...args) => events.addEventListener(...args),
                    removeEventListener: (...args) => events.removeEventListener(...args),
                    dispatchEvent: (event) => events.dispatchEvent(event),
                    options,
                    destination: {},
                    audioWorklet: hasWorklet ? { addModule } : undefined,
                    decodeAudioData: async (data) => {
                        if (!/^(RIFF|ID3)/.test(new TextDecoder().decode(data.slice(0, 4))))
                            throw new DOMException("Decoding failed", "EncodingError");
                        return { duration: 1 };
                    },
                    resume: async () => {},
                    close: vi.fn(async () => {
                        context.state = "closed";
                        events.dispatchEvent(new Event("statechange"));
                    }),
                };
                contexts.push(context);
                return context;
            }
        },
    );
    vi.stubGlobal(
        "AudioWorkletNode",
        class {
            constructor(context, name, options) {
                this.name = name;
                this.options = options;
                worklets.push(this);
                this.port = {
                    posted: [],
                    postMessage(message) {
                        this.posted.push(message);
                    },
                    onmessage: null,
                };
            }
            connect() {}
            disconnect() {}
        },
    );
    return { contexts, worklets };
}

/**
 * The processor class a worklet module registers, caught by stubbing the AudioWorkletGlobalScope it reads at import
 * time. `importModule` does the import so its path resolves from the caller; the globals stay stubbed until
 * `vi.unstubAllGlobals()`.
 */
export async function loadWorkletProcessor(importModule, sampleRate) {
    let processor;
    vi.stubGlobal("sampleRate", sampleRate);
    vi.stubGlobal("currentTime", 0);
    vi.stubGlobal(
        "AudioWorkletProcessor",
        class {
            constructor() {
                this.port = { postMessage() {}, onmessage: null };
            }
        },
    );
    vi.stubGlobal("registerProcessor", (_name, registered) => {
        processor = registered;
    });
    await importModule();
    return processor;
}
