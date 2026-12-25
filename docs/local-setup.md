# Local setup

The local browser preview needs a private asset directory. It holds the character model and the material files. This page shows how to make that directory with one command.

## Quick start

From the repository root, run:

```sh
npm ci
npm ci --prefix web
npm run setup:local
npm start
```

`npm run setup:local` does these steps:

1. It asks for the directory. The default is the value in `.env.local`, or `~/Humanoit`.
2. It shows a link to the [publisher terms](https://www.unrealengine.com/eula/unrealengine) and asks you to agree. The files include MetaHuman data from Epic Games. It downloads nothing until you agree.
3. It downloads the manifest from `https://humanoit.dev/character/manifest.json`.
4. It downloads each file that the manifest lists and checks its SHA-256 hash and size. A file that fails the check is not saved.
5. It downloads and checks the library: the Lexi and Sora 05 faces, skin, hair, feet and tracking tools, about 51 MB. A failed library file only turns off its own feature.
6. It writes `sha256.json` and `manifest.json`. The editor needs these two files.
7. It sets `HUMANOIT_PREVIEW_HOME` in `.env.local`. Git ignores this file.

The files come from `humanoit.dev`, the same source that the hosted editor uses. The download is about 83 MB. Run the command again at any time. It keeps each file that has a valid hash and downloads only the files that are missing or changed.

## Address and saved projects

`npm start` uses port 3000. If another app uses that port, it tries 3001, 3002 and so on up to 3009, then prints the address. Use `npm start -- --port=4000` to choose a port. Port 5850 must be free for the backend.

With Rust installed, projects are saved in `~/Humanoit/Projects/humanoit.sqlite` and appear at every port. Set `HUMANOIT_DATABASE` to use another file. A deleted project can be restored with **Undo**. The backend erases it after 30 days.

Browsers keep their own saves and folder permissions separately for each address. To move projects that you saved in the browser at port 5848, run `npm start -- --port=5848`, open each one and use **Save As**.

## Options

| Option | Use |
|---|---|
| `--home <directory>` | Use this directory. The command does not ask. |
| `--source <url>` | Download from this URL instead of `https://humanoit.dev/character`. |
| `--yes` | Accept the default directory. The command does not ask for it. This does not accept the terms. |
| `--accept-terms` | Confirm that you reviewed and accept the publisher terms. Use this for scripted runs. |

The directory must be outside the checkout. Its parent directory must exist.

## Directory layout

```text
<home>/PrivateAssets/
  CharacterRuntime/   model.json, calibration.bin, five *.student files, sha256.json
  Materials/          foot.gz, lining.bin, makeup-*.gz files, manifest.json
  Library/            faces, skins, hair and tools
```

The editor rejects `CharacterRuntime` and `Materials` if they hold extra files. Do not put other files in these two folders.

`Library` holds the optional face, pose and anatomy tools. The editor starts when `Library` is empty. To add the tools, see [Browser preview](packages.md#browser-preview).

## Errors

| Message | Cause | Action |
|---|---|---|
| `Review the terms, then run again with --accept-terms` | The command cannot ask because it has no terminal. | Review the terms. Then add `--accept-terms`. |
| `Unexpected model inventory` | `CharacterRuntime` has a missing or extra file. | Run `npm run setup:local` again. Remove each extra file that the command reports. |
| `Unexpected material inventory` | `Materials` has a missing or extra file. | Do the same action. |
| `ENOENT ... realpath` | `HUMANOIT_PREVIEW_HOME` points to a folder that does not exist. | Run `npm run setup:local`. |
| `Model digest mismatch` or `Material mismatch` | A file changed after the download. | Run `npm run setup:local` again. It replaces the changed file. |
| `Choose a directory outside the checkout` | The directory is inside the repository. | Choose another directory. |
