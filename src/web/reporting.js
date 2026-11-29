import { toast } from "./toast.js";
import { errorText } from "../notice.js";

export function reportLoadFailure(description, error) {
    console.error(`Error loading ${description}:`, error);
    toast(`Could not load ${description}: ${errorText(error)}`, { title: "Loading" });
}

/** Toasts a notice, the `{ message, title, quietKey }` a component reports through `onNotice` or a NoticeEvent. */
export const notify = ({ message, title, quietKey }) => toast(message, { title, quietKey });
