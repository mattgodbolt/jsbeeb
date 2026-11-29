import { toast } from "./toast.js";

export const errorText = (error) => error?.message ?? `${error}`;

export function reportLoadFailure(description, error) {
    console.error(`Error loading ${description}:`, error);
    toast(`Could not load ${description}: ${errorText(error)}`, { title: "Loading" });
}

export function reportIgnoredFiles(name, ignored) {
    if (!ignored.length) return;
    toast(`Loaded ${name}. The archive also holds ${ignored.join(", ")}, and only one file is loaded from it.`, {
        title: "Archive",
    });
}

/** Toasts a notice, the `{ message, title, quietKey }` a component reports through `onNotice` or a "notice" event. */
export const notify = ({ message, title, quietKey }) => toast(message, { title, quietKey });

export const showNotice = (event) => notify(event.detail);
