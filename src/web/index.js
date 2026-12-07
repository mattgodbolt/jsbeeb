/**
 * `jsbeeb/web`: a BBC Micro on a page's canvas, with no Node imports. See docs/embedding.md.
 *
 * @experimental until `createBeeb` tier 1: what it exports may change in a minor version.
 * @module jsbeeb/web
 */
export { buildMachine } from "./build-machine.js";
export { allModels, findModel } from "../models.js";
export { DisplayMode } from "./canvas.js";
export { KeyLayout } from "../keymap.js";
export { MidiInterrupt } from "../machine-spec.js";
export { DriveTracks } from "../url-params.js";
export { AudioOutputs } from "../audio-output.js";
export { NoticeEvent, NoticeKind } from "../notice.js";
export { AudioState, AudioStateEvent } from "./audio-handler.js";
export { Light, LightsEvent } from "./lights.js";
export { LoadFailureEvent, MachineErrorEvent, ResetEvent } from "./beeb.js";
export { MicrophoneEvent, MicrophoneState } from "./analogue-inputs.js";
