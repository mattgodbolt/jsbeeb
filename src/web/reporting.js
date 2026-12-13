import { toast } from "./toast.js";
import { errorText, NoticeKind } from "../notice.js";
import { MicrophoneState } from "./analogue-inputs.js";

export function reportLoadFailure(description, error) {
    console.error(`Error loading ${description}:`, error);
    toast(`Could not load ${description}: ${errorText(error)}`, { title: "Loading" });
}

/** Toasts a notice, the `{ message, title, quietKey }` a component reports through `onNotice` or a NoticeEvent. */
export const notify = ({ message, title, quietKey }) => toast(message, { title, quietKey });

/**
 * The page's answer to a NoticeEvent: its words, followed for unsaved changes by where to save them, or for a
 * VideoNuLA notice the answer given for that kind.
 */
export const answerNotices =
    ({ missingVideoNula, nulaOverComposite }) =>
    (notice) => {
        switch (notice.kind) {
            case NoticeKind.general:
                notify(notice);
                break;
            case NoticeKind.unsavedChanges:
                notify({ ...notice, message: `${notice.message} Use the drive's Save button to keep a copy.` });
                break;
            case NoticeKind.missingVideoNula:
                missingVideoNula(notice);
                break;
            case NoticeKind.nulaOverComposite:
                nulaOverComposite(notice);
                break;
            default:
                throw new Error(`Unknown notice kind: ${notice.kind}`);
        }
    };

/** The page's answer to a MicrophoneEvent: the status line, and turning the setting off when the microphone is. */
export const answerMicrophone =
    ({ showStatus, turnOff }) =>
    ({ state, reason }) => {
        switch (state) {
            case MicrophoneState.requesting:
                showStatus("Requesting microphone access...");
                break;
            case MicrophoneState.connected:
                showStatus("Microphone connected successfully");
                break;
            case MicrophoneState.failed:
                showStatus(`Error: ${reason}`);
                turnOff();
                break;
            case MicrophoneState.noChannel:
                turnOff();
                break;
            default:
                throw new Error(`Unknown microphone state: ${state}`);
        }
    };
