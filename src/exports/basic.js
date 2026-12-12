/**
 * `jsbeeb/basic`: BBC BASIC programs tokenised and installed, and a running program read from BASIC's workspace. Runs
 * in Node and the browser. See docs/embedding.md.
 *
 * @module jsbeeb/basic
 */
export { create as createTokeniser } from "../basic-tokenise.js";
export { installBasic } from "../basic-loader.js";
import { readWait as readProcessorWait } from "../basic-state.js";

/**
 * What the program on `machine`, a Beeb or a MachineSession, is waiting for, as `{ kind, keyword }`, or null. `line` is
 * the line it is in, from lineHolding.
 */
export const readWait = (machine, line, keywords) => readProcessorWait(machine.processor, line, keywords);

export {
    basicRom,
    ErrorBlockPointer,
    findLine,
    firstStatement,
    holds,
    LanguageRomNumber,
    lineHolding,
    readPointers,
    readReportedError,
    readResidentIntegers,
    readVariables,
    romTitle,
    TextPointerBase,
    TextPointerOffset,
} from "../basic-state.js";
