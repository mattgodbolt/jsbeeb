# Two BBC Micros on a page built by Vite

A page that imports `jsbeeb/web` and builds it with Vite, with no Vite configuration of its own. `npm install`, then
`npm run dev`, or `npm run build` for `dist/`; `?disc=` names a disc, relative to the page, for the first machine to
boot.

jsbeeb 3.4.0 and earlier need configuring for Vite, so until a later release is out, install this checkout instead:
`npm pack` in the repository's root, then `npm install ../../jsbeeb-*.tgz` here.
