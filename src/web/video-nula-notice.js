import { noteFeature } from "./analytics.js";
import { toast } from "./toast.js";

export const VideoNulaFeature = "videonula";

const AfterSession = "One can be fitted once the shared session is over.";

/**
 * Tells the user what `notice` says, that the program wrote to a VideoNuLA the machine has not got, and offers to fit
 * one, which restarts the emulator. In a shared session fitting one would end the session, so it only says so.
 * @param {{notice: {message: string, title: string, quietKey: string}, inSession: boolean, fit: function(): void}} options
 */
export function offerVideoNula({ notice: { message, title, quietKey }, inSession, fit }) {
    noteFeature(VideoNulaFeature, "missing");
    toast(inSession ? `${message} ${AfterSession}` : message, {
        title,
        quietKey,
        action: inSession ? null : { label: "Fit one and restart", run: fit },
    });
}

/**
 * The page's answer to a program writing to the missing VideoNuLA: an offer, made once the emulator has let go, since
 * the write is raised mid-instruction; `inSession()` says whether a shared session is running, and fitting one sets
 * it in `settings`, so the URL records it, and then `restart`s, unless a session has started since the offer was made.
 */
export const answerMissingVideoNula =
    ({ inSession, settings, restart = () => window.location.reload() }) =>
    (notice) =>
        setTimeout(() =>
            offerVideoNula({
                notice,
                inSession: inSession(),
                fit: () => {
                    if (inSession()) {
                        toast(AfterSession, { title: "VideoNuLA" });
                        return;
                    }
                    settings.set({ hasVideoNula: true });
                    restart();
                },
            }),
        );

/**
 * The page's answer to the TV view showing NuLA colours that the machine's composite encoder cannot make: the notice,
 * once a page load and once the emulator has let go, offering to `switchToRgb`.
 */
export function answerNulaOverComposite({ switchToRgb }) {
    let told = false;
    return ({ message, title, quietKey }) => {
        if (told) return;
        told = true;
        setTimeout(() => toast(message, { title, quietKey, action: { label: "Switch to RGB", run: switchToRgb } }));
    };
}
