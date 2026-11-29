import { placePopup, popupBehaviour } from "./dom-utils.js";
import { PanelCloseEvent } from "./floating-panel.js";

/**
 * A menu fixed on the page under the button that opens it, or above it when there is no room below, built afresh
 * by `build` each time it opens, and closed as any popup is or when its panel closes.
 */
export class PopupMenu {
    /**
     * @param {object} options
     * @param {HTMLElement} options.opener - the button that opens and closes it
     * @param {string} options.className
     * @param {import("./floating-panel.js").FloatingPanel} options.floating - the panel it belongs to
     * @param {() => HTMLElement[]} options.build - its contents
     */
    constructor({ opener, className, floating, build }) {
        this._opener = opener;
        this._build = build;
        opener.setAttribute("aria-haspopup", "menu");
        opener.setAttribute("aria-expanded", "false");
        this._menu = document.createElement("div");
        this._menu.className = className;
        this._menu.setAttribute("role", "menu");
        this._menu.hidden = true;
        document.body.append(this._menu);
        opener.addEventListener("click", () => this.show(this._menu.hidden));
        popupBehaviour(
            this._menu,
            () => (this._menu.hidden ? null : [opener, this._menu]),
            () => this.show(false),
        );
        floating.addEventListener(PanelCloseEvent.type, () => this.show(false));
    }

    show(on) {
        if (on === !this._menu.hidden) return;
        this._menu.hidden = !on;
        this._opener.setAttribute("aria-expanded", String(on));
        if (!on) return;
        this._menu.replaceChildren(...this._build());
        const { left, top, bottom } = this._opener.getBoundingClientRect();
        const height = this._menu.offsetHeight;
        placePopup(this._menu, left, bottom + height <= window.innerHeight ? bottom : top - height);
    }
}
