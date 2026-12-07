import { addArchiveFetchers } from "../archive-fetchers.js";
import GitHubDiscs from "./github-discs.json";
import {
    describeBitshiftersEntry,
    describeGitHubEntry,
    describeHfeEntry,
    describeSthDisc,
    describeSthTape,
} from "./media-catalogue.js";

/**
 * Registers the public archives with the loader: each one's fetcher, its list for the media window, and a describer
 * for those whose entries can name the machine they need.
 */
export function addArchiveSources(media) {
    const { sthDiscs, sthTapes, hfe, bitshifters } = addArchiveFetchers(media);
    media.addLister("sth", async () => [
        ...(await sthDiscs.catalogue()).map(describeSthDisc),
        ...(await sthTapes.catalogue()).map(describeSthTape),
    ]);

    media.addLister("hfe", async () => (await hfe.catalogue()).map(describeHfeEntry));

    media.addLister("bitshifters", async () => (await bitshifters.catalogue()).map(describeBitshiftersEntry));
    media.addDescriber("bitshifters", async (path) => {
        const entry = (await bitshifters.catalogue()).find((file) => file.path === path);
        return entry && describeBitshiftersEntry(entry);
    });

    const gitHubDiscs = GitHubDiscs.map(describeGitHubEntry);
    media.addLister("github", () => gitHubDiscs);
    media.addDescriber("github", (location) =>
        gitHubDiscs.find((descriptor) => descriptor.ref === `github:${location}`),
    );
}
