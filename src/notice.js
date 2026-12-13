/** What a notice is about, for a listener that answers some kinds with more than their words. */
export const NoticeKind = Object.freeze({
    general: "general",
    missingVideoNula: "missingVideoNula",
    nulaOverComposite: "nulaOverComposite",
    unsavedChanges: "unsavedChanges",
});

/** Something a component wants the user told, which the page shows as a toast. */
export class NoticeEvent extends Event {
    static type = "notice";

    /**
     * @param {object} notice
     * @param {string} notice.message
     * @param {string} [notice.title]
     * @param {string} [notice.quietKey] the site's storage key for the user's answer to "stop showing this"
     * @param {string} [notice.kind] a NoticeKind
     */
    constructor({ message, title, quietKey, kind = NoticeKind.general }) {
        super(NoticeEvent.type);
        /** @type {string} */
        this.kind = kind;
        /** @type {string} */
        this.message = message;
        /** @type {string | undefined} */
        this.title = title;
        /** @type {string | undefined} */
        this.quietKey = quietKey;
    }
}

/** What an error says, for a notice: its message, or whatever was thrown, as text. */
export const errorText = (error) => error?.message ?? `${error}`;
