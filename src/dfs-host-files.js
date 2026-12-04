// Files from the host turned into DFS files: a name and load and execution addresses for each, from the first of
// these that has them: a `.inf` file beside it, an RPCEmu name suffix, the shape of tokenised BASIC, or nothing.

import { dfsNameProblem, isDfsDirectory } from "./dfs-catalogue.js";
import { InfSuffix, infName, parseInf, toBbcName } from "./vdfs-inf.js";

const DefaultDirectory = "$";
const BasicLoad = 0xffff1900;
const BasicExec = 0xffff8023;
const BasicFileType = 0xffb;
const LineStart = 0x0d;
const ProgramEnd = 0xff;

// RPCEmu keeps an untyped file's addresses in its host name as `,llllllll-eeeeeeee`, and a typed file's type as `,ttt`.
const AddressSuffix = /,([0-9a-f]{8})-([0-9a-f]{8})$/i;
const TypeSuffix = /,([0-9a-f]{3})$/i;

/**
 * @typedef {import("./dfs-catalogue.js").DfsFile & {path: string, how: string}} HostDfsFile `how` says where its
 *   addresses came from
 */

const leafOf = (path) => path.split("/").pop();
// What a host leaves in folders for itself: macOS's dot files and __MACOSX, Windows' desktop.ini and Thumbs.db.
const HostClutter = new Set(["__macosx", "desktop.ini", "thumbs.db"]);
const isHostClutter = (path) =>
    path.split("/").some((part) => part.startsWith(".") || HostClutter.has(part.toLowerCase()));

/** Whether `data` is a BASIC program as SAVE writes it: lines that each start with &0D, ending &0D &FF. */
export function looksLikeBasic(data) {
    const { length } = data;
    return length >= 2 && data[0] === LineStart && data[length - 2] === LineStart && data[length - 1] === ProgramEnd;
}

/** @returns {?{dir: string, name: string}} `D.NAME` or `NAME` as a DFS name, if it can be one */
function asDfsName(fullName) {
    const [, dir = DefaultDirectory, name] = /^(?:(.)\.)?(.*)$/.exec(fullName);
    return isDfsDirectory(dir) && !dfsNameProblem(name) ? { dir, name } : null;
}

const inRoot = (name) => (dfsNameProblem(name) ? null : { dir: DefaultDirectory, name });

/**
 * The DFS name a host name gives, without its RPCEmu suffix, the first that fits of: `D.NAME` as `.inf` practice
 * writes it, the host's dots as DFS's slashes as VDFS reads them, and the same without the extension.
 */
const nameFromHost = (leaf) =>
    asDfsName(leaf) ?? inRoot(toBbcName(leaf)) ?? inRoot(toBbcName(leaf.replace(/\.[^.]*$/, "")));

function addressesFrom(leaf, data) {
    const addresses = AddressSuffix.exec(leaf);
    if (addresses) {
        const [, load, exec] = addresses;
        return { load: parseInt(load, 16), exec: parseInt(exec, 16), how: "from its name" };
    }
    const type = TypeSuffix.exec(leaf);
    if (type && parseInt(type[1], 16) === BasicFileType)
        return { load: BasicLoad, exec: BasicExec, how: "BASIC, from its name" };
    if (looksLikeBasic(data)) return { load: BasicLoad, exec: BasicExec, how: "BASIC, by the look of it" };
    return { load: 0, exec: 0, how: "no .inf, so load and exec are 0" };
}

/**
 * @param {{path: string, data: Uint8Array}[]} hostFiles a drop's files, with any folders they came in
 * @returns {{files: HostDfsFile[], problems: string[]}} a problem for each file that cannot be a DFS file
 */
export function dfsFilesFromHost(hostFiles) {
    const wanted = hostFiles.filter(({ path }) => !isHostClutter(path));
    const byPath = new Map(wanted.map((file) => [file.path.toLowerCase(), file]));
    const infFor = (path) => byPath.get(`${path}${InfSuffix}`.toLowerCase());
    const files = [];
    const problems = [];
    for (const { path, data } of wanted) {
        if (path.toLowerCase().endsWith(InfSuffix)) {
            if (!byPath.has(path.slice(0, -InfSuffix.length).toLowerCase()))
                problems.push(`${path}: the file it describes is not among those dropped.`);
            continue;
        }
        const inf = infFor(path);
        const leaf = leafOf(path).replace(AddressSuffix, "").replace(TypeSuffix, "");
        if (inf) {
            const text = new TextDecoder("latin1").decode(inf.data);
            const named = asDfsName(infName(text)) ?? nameFromHost(leaf);
            if (!named) {
                problems.push(`${path}: its .inf names it ${infName(text) || "nothing"}, which DFS cannot hold.`);
                continue;
            }
            files.push({ ...named, ...parseInf(text), data, path, how: `from ${leafOf(inf.path)}` });
            continue;
        }
        const named = nameFromHost(leaf);
        if (!named) {
            problems.push(`${path}: ${dfsNameProblem(leaf)}, and no shorter form of it fits either.`);
            continue;
        }
        files.push({ ...named, ...addressesFrom(leafOf(path), data), locked: false, data, path });
    }
    return { files, problems };
}
