import { readLocalFile } from "#local-files";
import { stringToUint8Array } from "./binary.js";

export const runningInNode = typeof window === "undefined";

/** Why a disc or tape could not be loaded, in terms general enough to report. */
export const LoadFailures = Object.freeze({
    notFound: "not_found",
    http: "http",
    network: "network",
    unauthorised: "unauthorised",
    badImage: "bad_image",
    other: "other",
});

/** `error`, saying it failed for `reason` unless it already says why. */
export function failedFor(error, reason) {
    if (!error.loadFailure) error.loadFailure = reason;
    return error;
}

/** What `make` resolves to, any failure of it failing for `reason` unless it already says why. */
export async function failingFor(reason, make) {
    try {
        return await make();
    } catch (error) {
        throw failedFor(error, reason);
    }
}

const httpFailure = (url, status) =>
    failedFor(
        new Error(`Unable to load ${url}, http code ${status}`),
        status === 404 ? LoadFailures.notFound : LoadFailures.http,
    );

/** The bytes at `url`, fetched, failing as `not_found`, `http` or `network`. */
export async function fetchBytes(url) {
    const response = await failingFor(LoadFailures.network, () => fetch(url));
    if (!response.ok) throw httpFailure(url, response.status);
    return new Uint8Array(await response.arrayBuffer());
}

function loadDataHttp(url) {
    return new Promise(function (resolve, reject) {
        const request = new XMLHttpRequest();
        request.open("GET", url, true);
        request.overrideMimeType("text/plain; charset=x-user-defined");
        request.onload = function () {
            if (request.status !== 200) {
                reject(httpFailure(url, request.status));
                return;
            }
            if (typeof request.response !== "string") {
                resolve(request.response);
            } else {
                resolve(stringToUint8Array(request.response));
            }
        };
        request.onerror = function () {
            reject(failedFor(new Error(`A network error occurred loading ${url}`), LoadFailures.network));
        };
        request.send(null);
    });
}

let _assetBase = "";
let _assetFiles = {};

/**
 * Where the emulator's own files (ROMs, built-in discs and tapes, sounds, pictures, worklets) are served from: a URL or
 * path ending in a slash, or "" for paths relative to the page (in Node, to where readLocalFile looks). `files` gives
 * some of them URLs of their own, by their paths under public/.
 */
export function setAssetBase(base, files = {}) {
    _assetBase = base;
    _assetFiles = files;
}

/** The URL of `path`, a file under public/. */
export const assetUrl = (path) => _assetFiles[path] ?? `${_assetBase}${path}`;

const HtmlSniffBytes = 64;

/** Whether `data` starts as an HTML page does. */
export const looksLikeHtml = (data) =>
    String.fromCharCode(...data.subarray(0, HtmlSniffBytes))
        .trimStart()
        .startsWith("<");

/** `data`, loaded from `url`, failing if it is an HTML page, which a server gives in place of a file it lacks. */
export function refuseHtml(url, data) {
    if (looksLikeHtml(data))
        throw new Error(
            `${url} gave an HTML page, not the file: the server lacks jsbeeb's public/ folder; ` +
                "a page using createBeeb can give that folder's URL as its assets option",
        );
    return data;
}

let _nodeBasePath = null;

export function setNodeBasePath(basePath) {
    _nodeBasePath = basePath;
}

async function loadDataNode(url) {
    if (/^https?:\/\//.test(url)) return fetchBytes(url);
    return readLocalFile(url, _nodeBasePath);
}

export function loadData(url) {
    if (runningInNode) {
        return loadDataNode(url);
    } else {
        return loadDataHttp(url);
    }
}
