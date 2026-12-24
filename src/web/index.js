/**
 * `jsbeeb/web`: a BBC Micro on a page's canvas, with no Node imports. See docs/embedding.md.
 *
 * @module jsbeeb/web
 */
export { createBeeb } from "./create-beeb.js";
export { allModels, CoProcessor, findModel } from "../models.js";
export { Boot } from "./autoboot.js";
export { DisplayMode } from "./canvas.js";
export { KeyLayout } from "../keymap.js";
export { MidiInterrupt } from "../machine-spec.js";
export { DriveTracks } from "../url-params.js";
export { AudioOutputs } from "../audio-output.js";
export { NoticeEvent, NoticeKind } from "../notice.js";
export { PrinterOutputEvent } from "../printer.js";
export { AudioState, AudioStateEvent, BeebAudio, createAudio } from "./audio-handler.js";
export { Light, LightsEvent } from "./lights.js";
export { LoadFailureEvent, MachineErrorEvent, ResetEvent } from "./beeb.js";
export { MicrophoneEvent, MicrophoneState } from "./analogue-inputs.js";
