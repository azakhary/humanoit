# Humanoit backend

A small Rust server for running Humanoit on one computer. It listens on 127.0.0.1:5850, behind the Next.js pages. It serves the editor and the verified character files, and it keeps projects in SQLite. `npm start` builds and runs it.

## Layout

```text
src/
  main.rs         start, listen and stop
  lib.rs          the modules below
  config.rs       command line options
  state.rs        what every request shares
  error.rs        every error, its HTTP status and its message
  http/           routes
    guard.rs      only pages on this computer may use the API
    projects.rs   list, read, save, rename, delete and restore
    hairstyles.rs the personal hairstyle folder
    files.rs      editor build, character files and library
  store/          the SQLite project database
    schema.rs     runs the migrations
  project.rs      checks a project before it is stored
  hairstyles.rs   reads ~/Humanoit/Projects/Hairstyles
  catalog.rs      files that must match a known hash
  meshes.rs       GLB exports and meshes in ~/Humanoit/Projects
  disk.rs         reads a plain file safely
  names.rs        which filenames are allowed
  digest.rs       SHA-256
migrations/       SQL, run once each and in order
tests/            the whole server, one file for each area
```

To change the database, add a numbered file to `migrations/` and list it in `src/store/schema.rs`. Never edit one that was released.

## Checks

```sh
npm run test:server
npm run lint:server
```

Unit tests sit beside the code they check. The files in `tests/` cover the same behavior as the tests for the Node.js version:

| Rust | Node.js |
|---|---|
| `tests/projects.rs` | `tests/app/projects.test.mjs`, `tests/companion/projects.test.mjs` |
| `tests/hairstyles.rs` | `tests/platform/hairstyles.test.mjs` |
| `tests/site.rs` | `tests/platform/web.test.mjs`, `content.test.mjs`, `tests/companion/railway.test.mjs` |
| `tests/startup.rs` | `tests/platform/start-editor.test.mjs` |

Some of the Node.js tests check files that change on disk while a tab is open. Projects here are rows in a database, so those tests became version checks. Links, file modes and external edits are still tested for hairstyles and meshes, which are real files.

## Rules

- Requests that change projects must come from a page on this computer and carry the `X-Humanoit` header.
- A save must name the version it replaces. Two tabs cannot overwrite each other.
- A GLB export is a new file in the Projects folder. It never replaces one.
- A deleted project can be restored for 30 days.
- The hosted site, its payments and usage counts, Companion and the character conversions stay in Node.js.
