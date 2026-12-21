import { Boot, createAudio, createBeeb } from "jsbeeb/web";

// The first machine boots the disc named by ?disc=, a URL relative to the page.
const disc = new URLSearchParams(location.search).get("disc");

document.querySelector("button").addEventListener(
    "click",
    async () => {
        const [first, second] = document.querySelectorAll("canvas");
        const audio = createAudio();
        const media = disc ? { disc1: new URL(disc, location.href).href } : {};
        const boot = disc ? Boot.disc : Boot.none;
        // On the window for the console, and for tests/playwright/packed-package.spec.js.
        window.audio = audio;
        window.beebs = [
            await createBeeb({ canvas: first, audio, media, boot, fittings: { music5000: true } }),
            await createBeeb({ canvas: second, audio, model: "Master" }),
        ];
    },
    { once: true },
);
