/**
 * `jsbeeb/basic`: BBC BASIC programs tokenised and installed, and a running program read from BASIC's workspace. Runs
 * in Node and the browser. See docs/embedding.md.
 *
 * @module jsbeeb/basic
 */
export { create as createTokeniser } from "../basic-tokenise.js";
export { installBasic } from "../basic-loader.js";
export {
    basicRom,
    ErrorBlockPointer,
    findLine,
    holds,
    LanguageRomNumber,
    lineHolding,
    readPointers,
    readReportedError,
    readResidentIntegers,
    readVariables,
    readWait,
    romTitle,
    TextPointerBase,
    TextPointerOffset,
} from "../basic-state.js";
