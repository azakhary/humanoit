# Scene backgrounds

Open **Style → Scene** and use **Background → Import backgrounds** to select
your own local files. JPEG and PNG images fill the camera view; 2:1
equirectangular Radiance HDR and single-part OpenEXR panoramas support
image-based lighting. Panorama input is limited to 16384 × 8192 (16K), with a maximum visible GPU preview of 8K (or the renderer's lower limit),
and encoded HDR/EXR files to 576 MiB. Original file bytes remain intact.
Flat images retain the original 64 MiB and dimension limits. Imported media stay in the local project asset store; no remote
assets are fetched.

## Calibrate a panorama

The existing Rendering quality panel is shared above a two-option Scene
selector, styled like the Hair selector:

- **Light rig:** the five original presets, studio sliders, Close-up
  lighting, Nail reflections and both Point lights. Selecting this mode
  restores the last chosen rig (Nocturne if none was recorded) and disables
  environment lighting, without removing the selected backdrop.
- **Background** keeps your last studio preset and lamp settings for photos,
  solid colors and the studio backdrop. When you select an HDR or EXR
  panorama, the studio rig stays on while the reflection map loads. Once
  the map is ready, the panorama lights the character. If generation fails
  or you turn off environmental lighting, the studio rig takes over.

Background selection, projection, photo capture height, radius, orientation
and calibration are directly visible. Lighting, Camera and Character are
independent collapsibles. Project opening preserves previously saved
lighting settings (including older projects with both lighting sources).
An explicit Scene selector change applies the corresponding lighting mode.

- **Lighting:** Background brightness changes both the visible panorama
  and its environmental illumination. The environment light gain is independent:
  `gain = (brightness / 100) × (environment light / 200)`.
  The scale is 0–300%; 100% means half the map's original gain. Contact shadow
  defaults to 25% in grounded mode. Environmental lighting can be toggled
  off manually; explicitly selecting Background enables it again.
  **Lighting resolution** chooses a 1K (default), 2K, 4K or 8K maximum
  equirectangular lighting source, independent of the
  visible backdrop. Ordinary panoramas are never upscaled (tiny test images are padded to Three.js's minimum filter size). The downsampler averages
  linear HDR radiance with solid-angle weights, retaining small bright
  sources rather than point-sampling display colors. Derived sources are
  generated on demand in a separate WebGL worker, using the normal Three.js
  GGX filter. Finished maps are cached in memory and a bounded local browser
  database. The **Reflection cache** readout shows the total stored map
  payload (excluding database overhead). **Clear reflection cache** removes
  reusable maps from browser storage and this viewport's memory, without
  touching HDR files, calibration, or projects. The currently displayed map
  continues lighting the character until lighting is switched. This control
  is disabled while reflection generation is running. The viewport remains usable with temporary Softbox illumination. The chosen resolution is saved in the project only, not
  the scene HDR. Large maps require more memory; a decoded 16K RGBA16F
  panorama alone is 1 GiB, before GPU and filtered-map storage.
- **Camera:** Field of view uses the same horizontal lens and saved camera
  as the regular Camera controls. Start in perspective.
- **Background:** Infinite skybox responds to viewing direction; **Dome**
  approximates a finite dome and flat ground so pan and dolly produce
  approximate depth. Match photo capture height, dome radius, yaw, pitch
  and roll to the panorama. **Room** instead uses an editable floor outline,
  connected wall surfaces and an optional ceiling.
- **Character:** Placement X and Y move the photographic registration in
  horizontal directions (world X and Z). Placement Z (Ground level) adjusts the
  photographed ground. They do not move the rig or change body measurements.

A single panorama contains no real room geometry or depth; it cannot
reproduce arbitrary furniture or reliably occlude the character. Use an
infinite skybox or tune the dome for the chosen composition. There is no
new physical scene collision, pose adjustment, or character physics.
If the renderer enters its graphics recovery mode, imported backgrounds
are temporarily hidden to keep the simple preview usable; the project
settings are retained. Normal rendering restores the selected background.

## Room projection

Choose **Room** under **Style → Scene → Projection**. Start by setting
the original photo capture height, then select **Edit room perimeter**.

- The full equirectangular photo shows the floor outline in cyan. Drag
  its corners to the photographed floor/wall junctions. Double-click
  an edge to add a corner; double-click a corner to delete it.
- The perimeter starts as a 6 × 6 m square and supports up to 32
  authored nodes **per outline**, including concave rooms. Each outline
  must be simple and enclose the capture.
- Enable **ceiling perimeter** to close the upper surface. Double-click
  either outline to insert a node on that outline only; double-click a
  node to remove it. Floor-only nodes have virtual junctions interpolated
  along the ceiling edge; roof-only nodes belong to their corresponding
  wall face. Inserting near an opposite junction snaps the correspondence
  to that junction without adding a handle. With the ceiling off, open
  walls extend to the shared wall height and rays through the top see
  the infinite panorama.
- Click a wall face and check **Vertical wall**. Its upper rim is
  constrained to the vertical plane through the floor edge, not to the
  floor corners' individual X/Z positions. A ceiling node can slide
  along this plane and change elevation while the floor stays fixed.
  Where two nonparallel locked walls meet, the shared node moves only
  vertically. Locked walls appear green. Dragging a floor node recalculates
  affected upper plane constraints. If a floor-only bend requires a real
  roof junction, add the matching ceiling node or unlock one wall.
  Unchecking a wall retains the current geometry.
- **Flat ceiling** is enabled by default. Disable it to give every
  ceiling node an independent height. Select an upper node to enter
  its height numerically. Shift-drag changes *only* height; normal
  dragging on one locked wall uses a ray/plane intersection, and an
  unlocked corner drags horizontally at its own elevation.
  Re-enabling Flat ceiling replaces the heights with their average.
  All heights remain above the photo capture and within 1–30 m.
- For a vaulted ceiling, insert roof-only nodes at the gable peaks and
  raise them. With Flat ceiling off, click **Roof ridge**, then select
  two non-adjacent upper nodes. The pink line forces a triangulation
  edge between them. Repeat for non-crossing ridges, or select the same
  pair again to remove one. The ceiling supports piecewise-planar roofs;
  crossing ridges and unsupported interior junctions are not allowed.
- **Background rotation** turns the complete calibrated room and its HDRI
  together about the capture point. Both outlines, the sampled light positions
  and the pitch/roll correction stay registered to the photograph. The editor
  continues to show the original photo and its calibrated corner positions.
- Manual **Pitch adjustment** and **Roll adjustment** reproject the room
  corners onto the level floor and their individual or shared ceiling
  heights, retaining their original photographic positions, except that vertical wall constraints take
  precedence over upper corner photo positions. In nonflat mode, locked
  corner heights are also recalculated along their vertical edges.
  Impossible tilts (crossing the level horizon,
  exceeding the perimeter limits or invalid polygon geometry) leave the
  last valid calibration unchanged.
- **Auto pitch / roll** asks for the bottom and top of two distinct
  photographed vertical wall edges. Choose genuinely vertical edges
  in different viewing directions. Their two viewing planes determine
  the upright direction; yaw and capture height remain unchanged.
  The perimeter is reprojected to preserve its photo registration.
  A floor outline alone cannot uniquely determine camera tilt.
- Apply commits the draft in one undo operation; Cancel discards it.

The renderer intersects camera rays with the polygonal floor, wall
triangles and optional ceiling. Nonflat ceilings are triangulated over
their X/Z perimeter and explicit ridge edges (including concave outlines and collinear corners),
not reconstructed as arbitrary curved roofs. The floor remains horizontal.
The independent wall polygons use bounded prebuilt triangles shared by CPU ray tests and the shader. The renderer then samples the HDR in the direction
from the original capture to that surface. This approximates room
parallax without a mesh import or full scene editor. A ray that misses
the room uses the infinite panorama. Character X/Y/Z placement still
adjusts photographic registration. HDRI directional shadows use the
bounded floor and position estimated emitters on the room surfaces,
where present. Existing contact shadows remain separate. This is not a
collision mesh or a character-occluding depth buffer. Wall and ceiling
shadows are supported; furniture, geometry outside the room, and true
relighting are not implemented. Stay inside the calibrated room for best results.

## HDRI cast shadows

In **Background → Dome or Room → Lighting**, enable **Use environmental
lighting** and select **HDRI cast shadows**. New panoramas start at Medium.
Older Dome projects and calibrations without a saved quality reopen
with casts Off to preserve their appearance. Saved choices are retained.
Show the floor and enable **Dynamic shadows** in the active rendering
profile to see the effect.
The existing Contact shadow slider still controls the independent studio
contact mask. Cast shadow intensity controls how much of the photographed
ground illumination is attenuated; Cast shadow softness scales the
estimated angular spread of each light region (0 = hard silhouettes).

| Quality | Maximum directions |
| --- | ---: |
| Low | 4 |
| Medium | 8 |
| High | 16 |
| Ultra | 64 |

**Shadow resolution**, directly below the source budget, independently
selects 256 × 256, 512 × 512, 1024 × 1024 (default), or 2048 × 2048.
Any resolution can be combined with any enabled quality. Projects and HDR
calibration without this setting default to 1024 × 1024; the saved source
budget is retained. With shadows Off, the resolution is hidden but retained.

A CPU worker downsamples the decoded HDR to at most 1K using linear,
solid-angle-weighted radiance. The v2 probe identifies connected high-contrast
regions (including across the panorama seam) and stores their angular
moments separately from ambient fill. Unlike the original equal-energy
[median cut](https://vgl.ict.usc.edu/Research/MedianCut/), it does not turn
every diffuse wall into a separate hard shadow. Quality limits the number
of distinct regions, not a mandatory number of lights. Rotation, pitch and
roll transform the directions; ground weights include all incident light,
so diffuse and omitted sources are not renormalized into cast shadows.
The contrast threshold is a heuristic, not a physical emitter classifier.
Broad uniformly bright fields use the existing contact mask and ambient IBL.
The cache is versioned (old probes are regenerated), with 24 browser entries.
The original reflection atlas is retained as a cached fallback. Extraction
starts after the matching reflections are ready, so the two workers
avoid copying a large panorama at the same time. Disabling casts or
environment lighting cancels pending extraction. Saving a portable HDR
can include a cached probe when available.

**Show light sources** overlays gold dots at the actual shadow-sample
directions, with rings for approximate angular spread.
It is a transient viewport diagnostic and is omitted from still capture
and saved project/scene settings.

The viewport rasterizes the posed body and visible ordinary shadow-casting
meshes directly onto the calibrated horizontal ground plane. Each light's
mask is softened using its angular spread and added with its irradiance
weight. The accumulated texture attenuates linear panorama radiance on the
ground, before tone mapping. Room walls and ceilings independently receive
depth-tested shadows from the same posed meshes. This is a projected silhouette
approximation, not ray tracing: per-light softness is approximate, very
shallow light directions are bounded, and there is no HDRI self-shadowing,
colored shadow transmission, per-strand hair shadow, or occlusion by
photographed furniture. GPU-only deformed/skinned/instanced
meshes and fiber layers are not included in this first implementation.

Each extracted light is positioned on the calibrated finite dome or room surface, using the
same capture origin, orientation and geometry as the photograph. Placement X/Y
therefore shifts the sources relative to the rig; the silhouette projection
changes direction and length. Placement Z sets both shadow receivers to the
photographed ground height. These are approximate emitter positions (the
original panorama contains no true depth).

### Geometry-aware lighting

The Projection menu displays **Infinite skybox**, **Dome** and **Room**.
The saved Dome identifier remains `grounded`, so existing HDR metadata and
projects stay compatible. Infinite skybox uses the original distant IBL.

Dome and Room automatically use geometry-aware lighting when environmental
lighting is enabled:

- **Dynamic light weighting** integrates the cached HDR cells at a stable
  character-space lighting anchor (0.95 m above the rig origin), using the
  surface distance and angle to estimate their apparent solid angle. Ground
  weights are evaluated near the character's feet. Open-room rays remain
  distant, and a hidden emitter in a concave room is ignored. Diffuse fill
  and omitted regions are retained in the denominator. No probe extraction
  is needed when the placement or calibration changes.
- **Local environment mapping** reprojects the linear HDR radiance through
  that same geometry from the character anchor and filters it into a local
  PMREM. This replaces, rather than adds to, the global IBL for materials.
  A single local map is held on the GPU; it is rebuilt once after edits
  settle (120 ms), not on orbital camera movement or animation frames.
  The local panorama is capped at 1K for interactive cost, with four
  stratified samples per pixel. The original user-selected global
  reflection atlas remains cached and available during edits or on GPUs
  without renderable half-float support. The derived local map is not saved
  in the HDR metadata.
- **Room shadow receivers** use per-light depth tiles and geometric face
  normals to attenuate walls and ceilings, including independently
  triangulated sloping/vaulted ceilings. The selected resolution is the
  total depth atlas budget: e.g. Medium at 1024 uses a 3 × 3 grid of
  341 × 341 pixel tiles (1023 × 1023 atlas), in addition to the original
  full-resolution floor mask. Tiles update for each animation frame.
  Softness uses an approximate angular PCF filter. Dome retains floor
  shadow casting; its curved shell represents distant scenery rather than
  solid shadow-receiving walls.

These are local approximations to image-based lighting, not ray tracing.
The anchor does not follow individual animated limbs, tiny lights may
alias in the reprojected map, nearby sources are bounded, and a photo
alone cannot distinguish actual emitters from reflections. Room geometry
does not yet occlude the character, produce bounce lighting, or reconstruct
furniture. The wall pass adds GPU cost proportional to source count; use
Medium as the starting budget and inspect `humanoitSceneTiming.shadow()`
for the actual depth atlas and floor resolution.

Pose/geometry updates refresh the mask. Ordinary static camera orbit, pan
and zoom reuse it; changing placement, dome radius, capture height, light
alignment, room geometry or ground level regenerates it.
Playback uses the selected source budget and shadow resolution on every
rendered animation frame, without a 30 Hz update cap. The ground contact
mask follows each live cast. Other scenes retain their original contact
update cadence. During playback, padded, world-snapped bounds hold
the texel grid steady across small pose changes, re-centering by whole texels
or growing when required. Oversized grids shrink when they exceed 125% of
the current required extent, so a wide pose cannot permanently waste texels
during playback. Caster bounds follow the current uploaded vertex positions,
including wardrobe poses. Static draws use tight bounds. The adaptive
viewport can reduce screen resolution under load without resizing the
shadow map. Profile percentages and device memory limits still apply.
In DevTools (including the local web-mode editor), run
`humanoitSceneTiming.shadow()` to inspect a read-only snapshot of the
requested and allocated shadow texture dimensions, source count, world
meters per texel, playback flag and viewport width, height and scale.
This does not require enabling timing capture. Comparison view, reference
boards, the infinite skybox, studio rig mode, disabled floor, and graphics
recovery skip HDRI casts.
Actual frame rate depends on the caster geometry and GPU.

## Portable calibration and projects

**Save to Scene Library** asks for a scene name, creates a new Radiance
HDR with versioned calibration and the current FOV embedded, places it
in the local scene library, downloads the portable file, and selects the
saved copy. Original RGBE image bytes and unrelated header comments
remain unchanged. No texture re-decode is needed for the calibrated copy.
**Reset scene to defaults** restores the selected HDR's embedded
calibration and FOV. It is disabled when no defaults exist. Legacy matching
JSON calibration remains importable for HDR/EXR and is used as a fallback
when embedded defaults are absent. Portable embedded export is Radiance
HDR only (not EXR, JPG or PNG).

Opening a saved `.humanoit` project restores its actual saved camera,
lighting resolution and scene settings; opening does not reapply HDR
defaults. The project bundle carries the selected media. Neither a normal
project save nor a slider adjustment modifies the original HDR.
The versioned reflection cache is local to this browser, not part of exported files.

### Metadata format

The Radiance header contains the original optional scene block, before the resolution
line:

```text
# HUMANOIT_SCENE_BEGIN
# HUMANOIT_SCENE_DATA <base64 fragment>
# HUMANOIT_SCENE_DATA <base64 fragment>
# HUMANOIT_SCENE_END
```

The joined fragments are Base64-encoded UTF-8 JSON with `version: 1`,
validated `settings`, optional horizontal `fov` (degrees), and optional
`metadata` (title, description, author, license, source, tags). The payload
is bounded to 16 KiB; invalid and unsupported versions are rejected. The
record does not contain its own hash. Library indexing uses SHA-256 of the
complete HDR. Descriptors are inert and never cause external requests.
Future scene-format revisions should preserve compatibility with this
version.

HDRI shadow calibration and an optional reusable v2 light probe are
stored in a separate `# HUMANOIT_HDR_SHADOW_BEGIN/DATA/END` block (also
bounded to 16 KiB). Both quality and resolution are saved explicitly, even
when they are the current defaults. Older scene readers can ignore these comments and
retain their original calibration. The probe records algorithm version
and a SHA-256 digest of the resolution line plus RGBE payload, so editing
calibration does not change its identity; mismatched or invalid probe data
is regenerated. If the probe would exceed a file or header limit, the
export retains the settings and omits the probe. Original panorama pixels
are never rewritten. EXR uses
the local cache and project settings, without embedded HDR metadata.

Room calibration is stored independently in the optional
`# HUMANOIT_HDR_ROOM_BEGIN/DATA/END` block (version 1, at most 16 KiB).
Its payload contains the projection selection and capture-relative
floor/ceiling X/Z coordinates in metres, wall height, ceiling-enabled
flag, original calibration yaw (rotation anchor), optional per-wall
vertical constraint flags, and optional per-corner ceiling heights in metres
(`ceilingHeightsMeters`; absent for flat ceilings). Optional
`floorParams` / `ceilingParams` store ordered circular perimeter correspondence
and `ceilingRidges` stores forced roof edges using ceiling-node index pairs.
Older paired records load with implicit matching correspondence and
retain their calibrated geometry. Older room records
without an anchor adopt their saved background rotation on load. The original scene block records Grounded HDRI as the fallback
when Room is active, so older readers ignore the extension and still
open the panorama. Older Room-aware readers without vertical constraint or variable ceiling
support may fall back to Grounded HDRI for rooms with these fields. Malformed room data falls back to the original
calibration without losing the shadow settings or probe. The entire HDR
header remains limited to 64 KiB. Switching projection retains the room
outline, and Save to Scene Library embeds the metadata in a new .hdr.
No new file extension or third-party assets are introduced.

## Developer checks

```sh
npm run test:public
node --test tests/app/photo.test.mjs tests/studio-points.test.mjs tests/studio/realistic-preview.test.mjs
node scripts/qa/scene-background.mjs
node scripts/qa/scene-background-panel.mjs
node scripts/qa/hdri-shadow.mjs
# Optional synthetic shadow benchmark (hardware browser if available):
node scripts/qa/hdri-shadow.mjs --benchmark --ultra --hardware --frames=12
node scripts/qa/scene-reflections.mjs
# Optional high-memory CPU validation of actual 16K decoding:
node --max-old-space-size=6144 scripts/qa/scene-16k.mjs
npm run build
npm run packages:audit -- --source-only
```

The shadow benchmark reports GPU identity and median/p95 milliseconds per
shadow-mask update across resolutions with two sources, and across quality
limits at 1024 × 1024, comparing the old caps with full-quality playback. It does not measure total character/render
FPS or contact-shadow cost. Software rasterizer timings are not hardware
benchmarks. No automatic quality reduction is applied by the benchmark.

The browser check uses Chrome (or set `HUMANOIT_BROWSER_PATH` to its
executable) and synthetic media. For real-character review, use the normal
locally installed Humanoit asset packages and a panorama you are authorized
to use.

## Background reflection generation

When a new HDR or lighting resolution is selected, the visible backdrop
appears while the character uses temporary Softbox illumination (or its
already-selected studio rig). The non-modal status **Generating reflection
maps… (1K lighting) · Studio preview** does not lock the editor. A separate
OffscreenCanvas WebGL worker checks the browser cache, downsamples the
linear HDR source, runs the pinned Three.js PMREM GGX filter, reads the
finished half-float CubeUV atlas and transfers it to the main renderer.
The selected HDR intensity and orientation apply without regenerating the
atlas. Once ready, the authored rig is restored and the completed map is
installed without a project edit or undo step.

Switching scenes or resolutions cancels superseded work; an outdated
result cannot illuminate a new scene. If worker WebGL or reflection
generation fails, studio preview remains active; toggle environmental
lighting to retry. No silent synchronous fallback is used. The persistent
cache is optional and bounded to 512 MiB; renderer-local atlas cache to
384 MiB (plus the selected atlas when required). The cache key contains
the source content ID, source/resolution and filter/Three version.
HDR/EXR import and first backdrop upload still occur on the main thread;
final texture upload and new character-material shader variants can still
briefly stall. Actual GPU throughput is hardware-dependent. No fake
progress percentage is shown. Cached files are not embedded in HDR data.

To benchmark a cold generation, wait for the status to finish, clear the
reflection cache in Lighting, then turn environmental lighting off and on
(or change resolution). Close other Humanoit windows sharing this browser
origin first, since they can repopulate the shared disk cache. The cache
usage readout is logical stored payload, not actual allocated disk blocks;
the browser controls when freed database space is reclaimed.

## Optional scene-switch timing diagnostics

These diagnostics are off by default and never saved in a project. In the
running editor, open browser DevTools (F12), select Console, and enter:

```js
humanoitSceneTiming.clear()
humanoitSceneTiming.enable()
```

Switch Light rig → Background, select an HDR, switch back and repeat with
the same HDR. Optionally change the Lighting resolution and switch between
two scenes. The console prints one wall-clock summary per action. Then run:

```js
copy(humanoitSceneTiming.report())
```

Paste the JSON report into an issue or diagnostic message. If the console
does not provide `copy`, evaluate `humanoitSceneTiming.report()` and copy the
returned JSON string. Inspect the last trace with
`console.table(humanoitSceneTiming.latest()?.phases)`. Disable recording
with `humanoitSceneTiming.disable()`; reload also disables it.

The report retains at most 30 completed actions. It includes asset format
and dimensions, backdrop and illumination cache hit/miss, decode and
downsample, editor commit and identity fitting, character material/geometry
update, rig setMood, ground shadows, viewport CPU render submission and
net renderer program/texture/geometry counts. A next-animation-frame delay
is a browser scheduling signal, not a GPU presentation timestamp. Nested
spans may overlap; do not sum all their durations. An increased shader
program count is evidence of new programs, not a count or timing of all
compilations. Reflection jobs have their own action with cache lookup, CPU downsample,
renderer/converter setup, filter submission, GPU readback wait, disk cache
write and final viewport draw timings. Readback includes queued GPU work;
these are wall-clock phases, not isolated GPU timer queries. No network
requests or telemetry are introduced.
