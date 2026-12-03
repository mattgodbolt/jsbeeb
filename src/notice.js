/** Something a component wants the user told, which the page shows as a toast. */
export class NoticeEvent extends Event {
    static type = "notice";

    /**
     * @param {object} notice
     * @param {string} notice.message
     * @param {string} [notice.title]
     * @param {string} [notice.quietKey] where the user's answer to "stop showing this" is remembered
     */
    constructor({ message, title, quietKey }) {
        super(NoticeEvent.type);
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
