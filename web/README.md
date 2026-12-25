# Humanoit pages

The Next.js front end: the start page (`/`) and the editor page (`/editor`). The 3D editor itself is built by Vite from [`src`](../src) and served by the engine on port 5850. Next.js forwards every other address to it.

From the repository root, `npm start` builds and runs both. To work on these pages with live reload, keep `node scripts/start-editor.mjs --preview --port=5850` running and use `npm run dev:web`.

`npm test` runs the component tests, `npm run typecheck` checks types.
