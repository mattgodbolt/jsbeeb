export function readLocalFile(url) {
    throw new Error(`Cannot read ${url}: reading local files needs Node`);
}
