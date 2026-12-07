import { BbcDiscArchive } from "./bbcdiscs.js";
import { BitshiftersArchive } from "./bitshifters.js";
import { StairwayToHell } from "./sth.js";

/**
 * Registers the public archives' fetchers, so that `sth:`, `hfe:` and `bitshifters:` references load.
 * @param {{addSource(schema: string, fetcher: (path: string) => Promise<object>): void}} resolver a MediaResolver, or
 *   anything that registers sources as it does
 * @returns {{sthDiscs: StairwayToHell, sthTapes: StairwayToHell, hfe: BbcDiscArchive, bitshifters: BitshiftersArchive}}
 *   the archives, for whatever lists their catalogues
 */
export function addArchiveFetchers(resolver) {
    const archives = {
        sthDiscs: new StairwayToHell(),
        sthTapes: new StairwayToHell({ tapes: true }),
        hfe: new BbcDiscArchive(),
        bitshifters: new BitshiftersArchive(),
    };
    resolver.addSource("sth", (name) => archives.sthDiscs.fetch(name));
    resolver.addSource("tapeSth", (name) => archives.sthTapes.fetch(name));
    resolver.addSource("hfe", (path) => archives.hfe.fetch(path));
    resolver.addSource("bitshifters", (path) => archives.bitshifters.fetch(path));
    return archives;
}
