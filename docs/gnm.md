# GNM body

The third body engine is [Google GNM v4](../public/licenses/GNM.txt), Apache 2.0. It needs no Unreal Engine content.

## Open it

Without the MetaHuman files, from an empty clone:

1. Run `npm ci`, then `npm run dev:backend`, and open `http://127.0.0.1:5848/editor.html`.
2. The page asks for the MetaHuman files. Choose **Use GNM instead**, then **Download**.

With `npm run dev` and on the hosted site, which both open with the MetaHuman files:

1. Open the menu, choose **Change body engine**, then **GNM**.
2. Connect [Companion](companion.md#first-use) when the editor asks for it, then choose **Download**.

As long as the MetaHuman files are missing, the next start opens with GNM by itself. The hosted site and `npm run dev` keep the converted files in the browser, so Companion need not run the next time.

The local server or Companion fetches `gnm_body.npz` (79 MB) and the named expressions in `gnm_openxr_head.npz` (34 MB) from the publisher at a pinned commit, checks both against their SHA-256, converts them to `gnm.bin` (40 MB) and checks the output digest. The conversion also traces how open and how thick the skin is at every vertex, which takes about ten seconds. If you cancel, the next try goes on from the files that were complete.

| Files | Place |
| --- | --- |
| `gnm.bin` and, after the first photo, `gnm-face.bin` | `~/Humanoit/PrivateAssets/Packages` with `npm run dev:backend`, or the folder in `HUMANOIT_PACKAGES_ROOT` |
| The same from Companion | `~/Humanoit/PrivateAssets/Companion/Packages`, or below `HUMANOIT_HOME` |
| The same for tests and scripts | `Addons/body` in `~/Humanoit/PrivateAssets/Epic`, or in the folder in `HUMANOIT_EPIC_ROOT` |

To convert files you already have, run `node scripts/gnm/convert.mjs <gnm_body.npz> <gnm_openxr_head.npz> <gnm.bin>`.

To run the tests, copy the two files to `Addons/body` in a folder of their own:

```bash
HUMANOIT_EPIC_ROOT=<folder> node --test tests/gnm/*.test.mjs tests/app/bodies.test.mjs
```

Without the files the tests that need the body are skipped. `HUMANOIT_GNM_SOURCES`, a folder with the five publisher files that `services/gnm-source.mjs` lists, adds the test that installs both packages from them.

## What it offers

All tabs open on this body, with the controls of a MetaHuman except those listed below. New projects start with **Face fidelity** on. The body plugs in through `src/gnm/engine.js` as [Bodies](bodies.md) describes, and everything about it lives in `src/gnm/`.

These need MetaHuman data and do not show on GNM:

- body presets, community characters, the body **Blend** page, muscle definition, **Conform mesh** and **Custom mesh**
- the facial joints and the 51 expression shapes of an animation rig, and the DNA, `.body`, `.face` and template exports
- raw face channels without a published source, scanned surface relief and MetaHuman face packages
- **Hair output**, which bakes facial hair onto the maps of the MetaHuman head
- the seeded body and face variations of an assistant (`humanoit_vary`)

How the body tools reach the GNM mesh:

- `src/gnm/sculpt.js` runs **Sculpt**, **Proportions**, **Local contours**, chest and glute controls on the GNM rest shape and measures it again. `src/gnm/landmarks.js` finds the landmarks of the **Measure** page, and `src/gnm/shape.js` lists the loops of the girths.
- **References → Auto Align** fits **Body**, **Pose**, **Glutes**, **Wrists** and **Ankles** to photos, and body and pose to drawings. A measurement that you typed or pinned stays as it is. The pin beside a slider or a group releases it.
- `src/gnm/layout.js` spreads the published texture coordinates over a face tile and a body tile. **Makeup**, **Textures**, the material maps and the rigged GLB use them.
- `src/gnm/wearer.js` gives clothes the frames of this body with its joints where they expect them, cut in a stance with the legs under the hips and carried back to the pose on screen.
- Motions play live and as baked takes. A bake worker opens its own copy of `gnm.bin` (`src/gnm/motion-worker.js`). On the hosted site it reads the one that the browser keeps.
- **Pose → Rigging** binds the GNM skeleton and exports it with a clip. The face keeps the expression of the export, and the eyes and the jaw follow the head.
- **Export → Game-ready GLB** writes 52 bones and the 51 facial shapes. `src/gnm/head/mapped-expressions.js` says which channels make each shape. `src/gnm/export.js` plays them on the face in the editor and stores how far the skin, eyes, teeth, tongue and lashes move, so a shape at full strength is the face of the editor. In between, a game moves every point along a straight line: at half a blink the lid is up to 0.8 mm off, and a half turned eye up to 1 mm. The file holds no clip. Take the motion from the animation rig, or retarget your own by the bone names.

## Skin and eyes

GNM ships no colour maps. The body uses Humanoit’s procedural skin, folds, pores and lip relief. `src/gnm/face.js` measures the lids, nose and lips on the GNM head and carries them to the places the skin shader expects. The shared portrait colours the face. `src/gnm/complexion.js` adds what the rest of the skin needs, such as palms, soles, joints and the mouth lining, and depends on the skin tone. No Epic texture or face coordinate map is read.

The published eyeballs are replaced by globes with Humanoit’s cornea and iris, sized from the published ones. All pages of **Eyes** work, with gaze, blinking and playback. The lower lid gets a flat moist margin, which the published lid lacks.

## Face

The controls come from the shared lists in `src/head`, for GNM as for MetaHuman, and a face saved on one body cannot be opened on the other.

`src/gnm/head/` builds that head from the published model:

- `chart.js` lays the GNM skin over the reference face on which Humanoit's face fields are written, starting from the points in `places.js`. `regions.js` draws the region masks there, and `tables.js` sets how far each control goes. `archive.js` puts the result into the slots in which `src/head` reads the MetaHuman head, and `landmarks.js` says which GNM vertex lies at each MetaHuman vertex that a tool names.
- `channels.js` builds every expression channel from Google's named expressions. The few that Google does not publish, such as a flared nostril, are drawn in `fields.js`. `expression.js` plays the channels: the jaw turns on its hinge with the lower teeth and the tongue, closed lids meet over the actual eyeball (`closing-lids.js`), lips do not pass through each other (`closing-lips.js`), and lips and cheeks rest on the teeth, with the skin around them drawn along.
- `teeth.js` places Humanoit's procedural teeth on the published arches. `library.js` holds the starter faces: twelve women and men from different regions, with their own eyes and colors. `starters.json` stores their shapes. `node scripts/gnm/starters.mjs <gnm-face.bin> src/gnm/head/starters.json` draws them from the same description of people that photo fitting uses.
- `eye-form.js` and `cheek-form.js` give the average face what averaging took from it: eyes as wide and as open as an adult's, with a fold, a lid plate and an inner corner, and cheeks with a cheekbone and a fold beside the nose. `open-eyes.js` and `cheek-form.js` change the converted data once when it loads, so every shape, expression and pose builds on them. Every control still rests at zero.

The skin, the eyes, the teeth and all facial hair are drawn by the shared portrait (`src/portrait`). `src/gnm/portrait.js` gives it the reference face its fields are written on and the same places on the posed head.

`tests/gnm/face-controls.test.mjs` moves every control of the shared lists on the installed GNM body and checks that it acts in its own place, on its own side, and returns at zero. A new control is covered as soon as it is listed. A new group needs a place in that file.

## Fitting a face to photos

Add photos of one person under **References** in the **Face** tab, one to six of them, from any side and with any expression. **Auto Align** fits:

| Choice | Result |
| --- | --- |
| Face | The person at rest. A smile in the photo does not end up in the face. |
| Face + expression | The same, with the expression of the photo in view |
| Expression only | Keeps the face |
| Eyes only, Mouth only | Takes that part of the person into the current face |
| Photo only | Places the photo and its camera |

**Lips → Fit lips from photo** is the same as **Mouth only**. **Expression → From a photo** reads the expression or the movement of the brows from a photo that stays out of the project. **Solve Appearance** then matches skin, eyes, lip color, brows, light and, with **Face fidelity**, facial hair.

The first fit downloads **GNM photo fitting**: Google's small landmark model `glr_head_small` (33 MB) with its description, Google's identity sampler (1 MB), and `gnm_openxr_head.npz` again, which tells which body vertex each landmark is. They are checked against their SHA-256 and become `gnm-face.bin` (31 MB). To convert files you already have, run `node scripts/gnm/landmarks.mjs <model.tflite> <metadata.json> <gnm_openxr_head.npz> <identity_decoder_model.npz> <gnm.bin> <gnm-face.bin>`. Photos are read in the browser and never leave the computer. No Python is needed.

**Face → Precision → Reference → Fit from GLB or OBJ** fits a scanned head the same way. `scan-photos.js` takes pictures of the scan from the front and both sides, whatever its units and whichever way it stands, and `src/gnm/likeness/surface.js` then lets the skin settle on the scan itself. The scan should show a face at rest. Its fine relief is not taken over, and the head keeps its size.

`src/gnm/photo/find-head.js` runs the model on the MediaPipe runtime the editor already ships. It returns 729 landmarks, each a vertex of the GNM head, and how sure it is of each. `src/gnm/likeness/` finds the most likely person behind them: `solve.js` weighs how people differ, the eye form and local corrections, shared by all photos, against an expression and a camera for each photo. `person.js` writes the result into the id of the face, so projects, face files, blends and undo carry it like any other face.

- **How people differ.** `services/gnm-people.mjs` draws 12,000 heads from Google's sampler, of two sexes and four regions, and stores in `gnm-face.bin` along which 113 ways they vary, as movements of the body's own shape components and skin points. A photo shows the front of a face. The skull, jaw, ears, neck and profile are those that people with such a face most likely have. The solver looks for the person among women and among men and keeps the likelier one. A chin darkened by stubble (`beard-shade.js`) in a photo that is not turned far to the side counts for a man. No setting shows or stores this.
- **Where a landmark lies.** The model puts its marks beside the vertices they are named after: about 3 mm inside each corner of an eye, and towards the middle of the lids. Fitted without that, eyes come out too small. `marks.js` holds the distance of each mark, measured on 576 pictures of the GNM head with known shapes and on Google's sample photos. A new landmark model needs new measurements.
- **Skin.** `photo-skin.js` keeps the folds of an expression out of the skin of a fitted face. With **Face fidelity**, `expression-folds.js` puts them into the expression maps instead, which show them as far as the face makes the expression again. `photo-skin.js` also matches the middle tone of all skin between brow and mouth, takes the skin under stubble from the cheeks, and turns the stubble into **Beard** settings. `src/gnm/head/finish.js` holds how rough the skin, how dark the lashes and how sharp the lips and irises are, for fitted and starter faces.

## Eyebrows, eyelashes and facial hair

Eyebrows and facial hair are Humanoit's procedural fibres, planted on the GNM skin through the same chart. `src/gnm/head/lashes.js` grows the eyelashes from the rims of the GNM lids in the same seven kinds. No MetaHuman lash card or vertex correspondence is used. The shared portrait keeps them on the skin through shape, expression, blinking and pose.

## Hands

GNM’s fingers are spaced and jointed differently from the hands the shared finger controls were set on. `src/gnm/hands.js` holds the response of each finger, measured by skin contact, so that a grip closes on the palm, whatever the body pose does with the fingers. `src/gnm/hinges.js` keeps the thickness of a bent knuckle and closes the fold in front of it. `src/gnm/refine.js` splits the quads of the fingers in four, so a bent finger keeps a round outline. The published vertices stay where they are.

The published fingers have no nails. New GNM projects switch on Humanoit’s raised nail plates for fingers and toes.

## Feet

GNM ends each foot in one rounded block without toes. Humanoit replaces everything below the ankle loop with its own mesh: five separate toes, joint loops, nail beds and soles, with new weights. Its bones are placed after the lower leg of [BodyParts3D](../public/licenses/BodyParts3D.txt), CC BY 4.0. The mesh is stored in `src/gnm/foot-asset.json` and follows the body shape at run time. Left and right are mirrored.

The foot is sculpted as a set of joined tubes on the bones (`scripts/gnm/foot_sculpt.py`). Pointing, rolling and turning the ankle and bending the toes pose the same sculpt. The difference from plain skinning is stored as pose correctives in the same file and scaled with the foot.

To rebuild it you need the published body (`gnm_body.npz`), the lower leg atlas (`lower-leg.bin`) and Python with NumPy:

```bash
python scripts/gnm/make_foot.py <gnm_body.npz> <lower-leg.bin> src/gnm/foot-asset.json
```

A new foot changes the traced skin, so convert the body again afterwards, fit Footsie 2 again and update the sizes and digests in `services/pack-files.json`.

The shape was judged by eye against reference renders of other human feet, including a MetaHuman foot viewed side by side. No MetaHuman vertex, face, UV, weight, bone or texture is copied, projected or shrink-wrapped.

## Footsie 2 on GNM

The Footsie 2 files are registered to the Epic body. To use them on GNM, a maintainer who has both the character pack and Footsie 2 installed fits them once:

```bash
node scripts/gnm/fit-footsie.mjs <private pack root> <gnm.bin>
```

This writes `Addons/footsie2-gnm/` in the same private pack. The GNM toes already swell and narrow, so they take only part of the Footsie 2 displacement. The editor reads those files and the existing Footsie 2 atlas and animation. It does not read Epic data while running. Neither the input nor the fitted files belong in the repository.
