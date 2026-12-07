import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";

import { RepoRoot } from "./repo-files.js";

const StaticImport = /^(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)";|^import\s+"([^"]+)";/gm;
const DynamicImport = /\bimport\(\s*"([^"]+)"\s*\)/g;
const PackageImports = JSON.parse(readFileSync(path.join(RepoRoot, "package.json"), "utf8")).imports;
const NodeBuiltins = new Set(builtinModules);
const BrowserPackages = ["pako", "smoothie"];
const ViteQueries = ["raw", "worker&url"];

const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

/** The comment-free code of `file`, a path from the repository's root. */
export const codeOf = (file) => withoutComments(readFileSync(path.join(RepoRoot, file), "utf8"));

/** Each import in `code`, static or written out in an import(): its `specifier` and its `query` ("" for none). */
const importsIn = (code) =>
    [...code.matchAll(StaticImport), ...code.matchAll(DynamicImport)].map(([, ...specifiers]) => {
        const [specifier, query = ""] = specifiers.find(Boolean).split("?");
        return { specifier, query };
    });

/** A module as the rules see it, from its comment-free `code`. */
export const moduleOf = (file, code) => ({ file, code, imports: importsIn(code) });

/** Where `specifier`, imported by `file`, leads: a path from the repository's root, or the specifier as it is. */
function resolve(file, specifier) {
    if (specifier.startsWith(".")) return path.posix.join(path.posix.dirname(file), specifier);
    if (specifier.startsWith("#")) return path.posix.normalize(PackageImports[specifier].default);
    return specifier;
}

/**
 * Every module of ours that `root` reaches, directly or not, by its path from the repository's root, following a `#`
 * import to what package.json's imports give under the `default` condition, as a browser build does.
 */
export function importGraph(root) {
    const modules = new Map();
    const visit = (file) => {
        const module = moduleOf(file, codeOf(file));
        modules.set(file, module);
        for (const { specifier } of module.imports) {
            const target = resolve(file, specifier);
            if (target.startsWith("src/") && !modules.has(target)) visit(target);
        }
    };
    visit(root);
    return modules;
}

const packageName = (specifier) =>
    specifier
        .split("/")
        .slice(0, specifier.startsWith("@") ? 2 : 1)
        .join("/");

const isOurs = (specifier) => specifier.startsWith(".") || specifier.startsWith("#");
const isBuiltin = (specifier) => specifier.startsWith("node:") || NodeBuiltins.has(specifier);

/** What would keep a module from running in a browser, each as a function from a module to what it finds. */
export const BrowserRules = Object.freeze({
    "a Node built-in": ({ imports }) => imports.map(({ specifier }) => specifier).filter(isBuiltin),
    "a package not known to bundle for the browser": ({ imports }) =>
        imports
            .map(({ specifier }) => specifier)
            .filter((specifier) => !isOurs(specifier) && !isBuiltin(specifier))
            .filter((specifier) => !BrowserPackages.includes(packageName(specifier))),
    "a Vite query beyond those allowed": ({ imports }) =>
        imports.filter(({ query }) => query && !ViteQueries.includes(query)).map(({ query }) => `?${query}`),
    "an import of JSON": ({ imports }) =>
        imports.map(({ specifier }) => specifier).filter((specifier) => specifier.endsWith(".json")),
    "an import() of a name not written out": ({ code }) =>
        [...code.matchAll(/\bimport\(\s*(?!"[^"$]*"\s*\))[^)]*\)/g)].map(([found]) => found),
    "a Node global": ({ code }) =>
        [
            ...code.matchAll(
                /(?<![.\w])(?:process\.|Buffer\.|require\(|__dirname\b|__filename\b|import\.meta\.(?:dirname|filename)\b)/g,
            ),
        ].map(([found]) => found),
});

/** What each rule finds in the modules of `graph`, as "file: rule: what". */
export const browserBreaches = (graph) =>
    [...graph.values()].flatMap((module) =>
        Object.entries(BrowserRules).flatMap(([rule, finds]) =>
            finds(module).map((found) => `${module.file}: ${rule}: ${found}`),
        ),
    );
