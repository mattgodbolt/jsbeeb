/** The audio worklets, each built into one file under public/ by tools/build-worklets.js: where, and from what. */
export const Worklets = Object.freeze({
    soundChip: { file: "worklets/audio-renderer.js", source: "src/web/audio-renderer.js" },
    music5000: { file: "worklets/music5000.js", source: "src/music5000-worklet.js" },
    bbcSound: { file: "worklets/bbc-sound.js", source: "src/web/bbc-sound-worklet.js" },
});
