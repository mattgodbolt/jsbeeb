/**
 * What jsbeeb offers a program that is not the web page: a machine to drive
 * headless, the session the MCP server wraps around it, the models, and the
 * pieces that describe and feed a machine. Electron starts from src/app/app.js
 * through package.json's main; the page starts from src/main.js.
 */
export { MachineSession } from "./machine-session.js";
export { allModels, CoProcessor, findModel } from "./models.js";
export { PageHistory } from "./replay.js";
export { TraceDepth } from "./instruction-trace.js";
export { DefaultStationId, FileServerStationId } from "./econet.js";

/** Parts of jsbeeb itself, which may change in any release: MachineSession is the one to build on. */
export { TestMachine } from "./test-machine.js";
export { machineSpec, nullIo } from "./machine-spec.js";
export { MediaResolver } from "./media-resolver.js";
