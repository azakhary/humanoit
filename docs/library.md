# Saved presets and outfits

[Saved outfits](#saved-outfits) use the same folder and rules, except where noted below.

**Save current** in **Hands → Shape** and **Feet → Shape** keeps the preset under `Library` in the Projects folder. Every project in that folder can use it, and so can another browser on the same folder. The local server, [Companion](companion.md#serve-a-projects-folder) and a folder chosen in the hosted editor use the same layout. Without a folder the preset stays in the browser. The save dialog names the destination before you save.

An older Companion or a connection approved before preset access was available keeps browser saves available, with a notice in the preset panel. If this browser already used Companion presets, saving stays locked until you restore access or disconnect. To approve access for the current Projects folder, choose **Disconnect**, then **Connect** in **Settings → Integrations → Companion** and review the prompt.

```
Library/
  hand/<id>.json           one hand preset
  hand/removed/<id>.json   the copy of a deleted one
  foot/<id>.json
  foot/removed/<id>.json
  outfit/<id>.json         one saved outfit
  outfit/<id>.humanoit     its clothing and maps
  outfit/removed/<id>.json
```

## Format

```
{"format":1,"kind":"hand","id":"<uuid>","name":"Long fingers","updated":1767000000000,"identity":{…}}
```

`kind` is `hand` or `foot`, `id` equals the file name, `name` has 1 to 64 characters and `identity` is the recipe of the preset. A record is at most 256 kB. A rename keeps fields which the editor does not know.

A damaged record is not listed and is left as it is. A record with a higher `format` is not listed either, and is never changed, renamed or deleted.

## Saving

A save uses a new ID. A failed folder operation shows a message and never redirects the save to the browser.

The local server and Companion take turns writing the same preset using a lock file. A browser folder uses a separate lock. The editor checks the timestamp from the open dialog and compares the contents again before replacing a file. If a conflict occurs, reload My presets and check both copies. A crash can leave a hidden `.tmp` or `.lock` file. Remove these only after stopping all servers and closing editors using the folder.

## Deleting

**Delete** verifies a complete copy in `removed` before removing the original. A different nonempty backup blocks deletion and leaves both files untouched. A folder or link named `<id>.json` in `removed` also blocks changes. A matching backup hides a reappearing preset. Deleted copies stay in `removed`. To restore a preset, move its file from `removed` back to the folder above it. If a file already exists there, compare the two before moving either one.

## When the folder cannot be reached

- The library still lists the presets of the browser, shows what is wrong and offers **Retry**.
- A folder chosen in the browser asks for access again. For a Companion folder, reconnect Companion in **Settings → Integrations → Companion**.
- While Companion holds presets for this browser and is away, saving is refused. Choosing **Disconnect** there, or **Forget folder**, returns saving to the browser. If local storage is blocked, the editor remembers the destination only until you reload or close the tab.
- If you set `HUMANOIT_PROJECTS`, verify that the disk is connected and that the folder exists. The preset library only creates the default Projects folder on first use. If you deliberately replace a folder at the same path, restart the local server or Companion after checking the replacement.
- A local server or Companion started before this version does not know the library. Restart the server, or [update Companion](companion.md#restart-or-update): finish running jobs, press **Ctrl+C** in its terminal, choose **Connect** in **Settings → Integrations → Companion**, copy the command and run it in the same terminal.

## Presets saved in the browser before

They stay in the browser and are not copied to the folder. While there is a folder, each tile says **Projects folder** or **This browser**. Renaming or deleting one does not touch the other place. Presets with the same ID and identity appear once, from the folder. The browser copy appears again after the one in the folder is deleted. If their identities differ, both are shown.

## Saved outfits

**Save outfit to library** in **Clothing** keeps the outfit in the Projects folder of the local server, or of a folder chosen in the hosted editor. Any browser on that folder can list, wear and delete it. Without a folder it stays in this browser. Outfits saved in the browser before stay there, and **Recent outfits** always do. While there is a folder, each saved tile says **Projects folder** or **This browser**.

**Companion does not open saved outfits yet.** An approval for hand and foot presets does not include them, so new outfits stay in this browser and the editor says so.

The record is `{"format":1,"kind":"outfit",…,"identity":{"version":1,"thumb":"data:image/jpeg;base64,…"}}`. The data file is a project file of at most 140 MB. The editor writes it with the neutral character, the clothing and its maps, and refuses to wear one with another character, a rig or attached files. The server checks only that it is a valid project file. It is written before the record and never changes. It is served only while the outfit is in the library, and read only when you wear the outfit. A damaged record or one with a higher `format` also stops its data from being served. A save which fails between the two files leaves a data file without a record. It is not listed and may be deleted by hand.

The website does not save a fitted garment which carries the shape of its wearer, to a folder either. One which is already in the folder can be worn.

**Delete** moves only the record to `removed`, so moving it back restores the outfit. To free the space, delete `outfit/removed/<id>.json` and `outfit/<id>.humanoit`. Wearing an outfit keeps its maps in the browser.
