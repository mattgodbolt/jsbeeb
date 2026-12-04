import { isDiscOrTapeName, unzip } from "../archive.js";

const isZipName = (name) => /\.zip$/i.test(name);
const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());

const promised = (call) => new Promise((resolve, reject) => call(resolve, reject));

/** @returns {Promise<{path: string, file: File}[]>} every file under `entry`, with its path from the drop */
async function filesUnder(entry, prefix = "") {
    const path = `${prefix}${entry.name}`;
    if (entry.isFile) return [{ path, file: await promised((resolve, reject) => entry.file(resolve, reject)) }];
    const reader = entry.createReader();
    const children = [];
    // A directory reader gives its entries in batches, and an empty batch when there are no more.
    for (;;) {
        const batch = await promised((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        children.push(...batch);
    }
    return (await Promise.all(children.map((child) => filesUnder(child, `${path}/`)))).flat();
}

/**
 * The files a drop carries, those in any folders dropped included. A drop's items can be read only while its event
 * is being handled, so this must be called before the handler first awaits anything.
 *
 * @param {DataTransfer} transfer
 * @returns {Promise<{path: string, file: File}[]>}
 */
export function readDrop(transfer) {
    const items = [...(transfer.items ?? [])].filter((item) => item.kind === "file");
    if (!items.length) return Promise.resolve([...transfer.files].map((file) => ({ path: file.name, file })));
    // An item with no file system entry, as some file managers' virtual files are, is still a file.
    const read = items.map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile());
    const filesOf = (got) => (got instanceof File ? [{ path: got.name, file: got }] : filesUnder(got));
    return Promise.all(read.filter(Boolean).map(filesOf)).then((found) => found.flat());
}

/**
 * Where a drop's files go: a disc or tape image, a zip holding one, or a save state, dropped on its own, opens as
 * itself; anything else is files to put on a DFS disc, a zip's contents in place of the zip.
 *
 * @param {{path: string, file: File}[]} dropped
 * @param {(name: string) => boolean} isSnapshotName
 * @returns {Promise<{media: File}|{hostFiles: {path: string, data: Uint8Array}[]}>}
 * @throws {Error} when an image comes with other files, which could only be a mistake
 */
export async function routeDrop(dropped, isSnapshotName) {
    const isMediaName = (name) => isDiscOrTapeName(name) || isSnapshotName(name);
    const [only] = dropped;
    if (dropped.length === 1 && only.path === only.file.name) {
        if (isMediaName(only.path)) return { media: only.file };
        if (isZipName(only.path)) {
            const data = await bytesOf(only.file);
            const entries = Object.entries(await unzip(data));
            if (entries.some(([path]) => isDiscOrTapeName(path))) return { media: only.file };
            return {
                hostFiles: entries.filter(([path]) => !path.endsWith("/")).map(([path, data]) => ({ path, data })),
            };
        }
    }
    const image = dropped.find(({ path }) => isDiscOrTapeName(path) || isZipName(path));
    if (image)
        throw new Error(`${image.path} is an image or archive; drop one of those on its own, not with other files.`);
    return {
        hostFiles: await Promise.all(dropped.map(async ({ path, file }) => ({ path, data: await bytesOf(file) }))),
    };
}
