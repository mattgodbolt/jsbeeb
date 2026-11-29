import { DefaultModel, findModel } from "../models.js";
import { guessModelFromHostname, ParamTypes } from "../url-params.js";
import { fittedRoms } from "./config.js";
import { toast } from "./toast.js";
import { keepLocally, localStore } from "./browser-storage.js";
import { Parameters } from "./parameters.js";

const fromStorage = {
    [ParamTypes.STRING]: (stored) => stored,
    [ParamTypes.INT]: (stored) => parseInt(stored, 10),
    [ParamTypes.FLOAT]: (stored) => parseFloat(stored),
    [ParamTypes.BOOL]: (stored) => (stored === undefined ? undefined : stored === "true"),
};

const suitsType = {
    [ParamTypes.STRING]: (value) => typeof value === "string" && value !== "",
    [ParamTypes.INT]: Number.isFinite,
    [ParamTypes.FLOAT]: Number.isFinite,
    [ParamTypes.BOOL]: (value) => typeof value === "boolean",
};

/** @returns {*} a setting's value as the URL, browser storage and its default give it, in that order of preference. */
function resolve(name, parameter, params) {
    const { type, valid, fromUrl = (value) => value, fit = (value) => value } = parameter;
    const usable = (value) => suitsType[type](value) && (!valid || valid(value));
    const candidates = [];
    if (suitsType[type](params[name])) candidates.push(fromUrl(params[name]));
    if (parameter.stored) candidates.push(fromStorage[type](localStore()[name]));
    const value = candidates.find(usable);
    return fit(value === undefined ? parameter.default : value);
}

/** The URL spellings of a model plus a fitting, from before fittings had settings of their own. */
export function mapLegacyModels(parsedQuery) {
    if (!parsedQuery.model) return;
    switch (parsedQuery.model.toLowerCase()) {
        case "masterturbo":
            parsedQuery.model = "Master";
            parsedQuery.coProcessor = true;
            break;
        case "bmusic5000":
            parsedQuery.model = "B-DFS1.2";
            parsedQuery.hasMusic5000 = true;
            break;
        case "bteletext":
            parsedQuery.model = "B-DFS1.2";
            parsedQuery.hasTeletextAdaptor = true;
            break;
    }
}

/** One setting has been set. A SettingsChangeEvent follows those for each setting in the change. */
export class SettingChangeEvent extends Event {
    static type = "setting-change";

    /** @param {string} name */
    constructor(name) {
        super(SettingChangeEvent.type);
        /** @type {string} */
        this.name = name;
    }
}

/** Settings have been set, together. */
export class SettingsChangeEvent extends Event {
    static type = "settings-change";

    /** @param {object} changes */
    constructor(changes) {
        super(SettingsChangeEvent.type);
        /** @type {object} each setting's name and the value it was set to, undefined where it was cleared */
        this.changes = changes;
    }
}

/**
 * The user's settings, resolved from the URL, browser storage and the
 * defaults. set() adopts a change, persists it and tells the subscribers;
 * whatever a setting reaches subscribes with on().
 */
export class Settings extends EventTarget {
    constructor({ urlState, parameters = Parameters }) {
        super();
        this.urlState = urlState;
        this.parameters = parameters;
        const params = urlState.params;
        mapLegacyModels(params);

        const requestedModelName = params.model || guessModelFromHostname(window.location.hostname);
        this.model = findModel(requestedModelName);
        if (!this.model) {
            toast(`There is no model called "${requestedModelName}". Using ${DefaultModel.name} instead.`, {
                title: "Model",
            });
            this.model = DefaultModel;
        }
        for (const [name, parameter] of Object.entries(parameters))
            if ("default" in parameter) this[name] = resolve(name, parameter, params);
    }

    /** A setting's value as the menu and the URL name it: the model by its synonym, or its name if it has none. */
    value(name) {
        return name === "model" ? (this.model.synonyms[0] ?? this.model.name) : this[name];
    }

    get fittedRoms() {
        return fittedRoms(this);
    }

    /** Calls `listener` with the new value whenever the setting `name` is set. */
    on(name, listener) {
        this.addEventListener(SettingChangeEvent.type, (event) => {
            if (event.name === name) listener(this[name]);
        });
    }

    /** Adopts `changes` (an undefined value clears a setting), persists them and tells the subscribers. */
    set(changes) {
        for (const [name, value] of Object.entries(changes)) {
            if (!(name in this.parameters)) throw new Error(`There is no setting called "${name}"`);
            const { fit } = this.parameters[name];
            if (fit && value !== undefined) changes[name] = fit(value);
        }
        for (const [name, value] of Object.entries(changes)) {
            const parameter = this.parameters[name];
            if (name === "model") this[name] = findModel(value) ?? this.model;
            else this[name] = value === undefined ? parameter.default : value;
            if (!parameter.stored) continue;
            if (value === undefined) localStore().removeItem(name);
            else keepLocally(name, value);
        }
        const slid = Object.keys(changes).some((name) => this.parameters[name].slid);
        this.urlState.set(changes, { settle: slid });
        for (const name of Object.keys(changes)) this.dispatchEvent(new SettingChangeEvent(name));
        this.dispatchEvent(new SettingsChangeEvent(changes));
    }
}
