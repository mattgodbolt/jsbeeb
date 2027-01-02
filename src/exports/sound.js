/**
 * `jsbeeb/sound`: standalone BBC Micro SN76489 sound chip, analog output filters, polyphase resampler, MOS
 * SOUND/ENVELOPE engine, sampled speech encoders, and WebAudio/headless renderer. Runs in Node and the browser.
 * See docs/embedding.md.
 *
 * @module jsbeeb/sound
 */
export { SoundChip, ToneCounterSteps, volumeTable } from "../soundchip.js";
export { Biquad } from "../biquad.js";
export { PolyphaseResampler } from "../resampler.js";
export {
    AudioBoards,
    AudioOutputs,
    DefaultAudioBoard,
    DefaultAudioOutput,
    isAudioOutput,
    outputStages,
} from "../audio-output.js";
export { ChipClockHz, ToneClockHz, frequencyToPeriod, noiseByte, toneBytes, volumeByte } from "../sound/sn76489.js";
export { BBCMosEngine, MosToSnChannel, mosPitchToSnPeriod } from "../sound/mos-engine.js";
export {
    encodeExilePulseSample,
    encodePcmToSnSpeech,
    linearToSnAttenuation,
    unpackSpeech4Bit,
} from "../sound/speech.js";
export { SoundRenderer } from "../sound/renderer.js";
export { SoundEngine } from "../web/sound-engine.js";
