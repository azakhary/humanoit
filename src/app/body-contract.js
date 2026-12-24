// Everything that the editor asks of a body. Each row says who has to answer and with what:
//   every   every body
//   figure  every body with a whole figure
//   added   every added body, because the tool would read MetaHuman's own mesh or data instead
//   own     only a body that wants something else than a MetaHuman gets
// tests/app/bodies.test.mjs asks the bodies all of it. The editor must not import this file: every
// baked motion is thrown away when a file that its workers read changes.
//
// A resting body stands on y 0 in the A-pose, faces +z with its left side at +x, and is about as
// tall as a MetaHuman. Positions are in metres and rotations are quaternions, x y z w. Vertices of
// the body and of its head are counted apart. "By name" means an object with those names as keys.
export const contract={
  // The entry in bodies.js. It holds data and must not import the code of the body, because launchers read it too.
  entry:{
    name:['added','string','What the menus call the body.'],
    about:['added','string','What it offers, on the button for a new character.'],
    terms:['added','object','Its licence line: texts and [text, link] pairs.'],
    notice:['added','object','The lines about the licence of its data that an export carries.'],
    file:['added','string','The package file without which it cannot open, as services/pack-files.json names it.'],
    packages:['own','object','What Companion downloads for it, by package name, as conversions in services/package-catalog.mjs. The one that brings file has the name of the body, and onDemand keeps it out of the files that every MetaHuman user is offered. converter is a file beside that one which exports a function of the same name: package-service.mjs calls it with {temp, download, progress, signal, mounted, kept}, where kept is a folder for finished downloads that outlives a cancelled installation. needs names a package that has to be installed first. onDemand packages wait until a tool needs them, and optional ones are not reported as missing.'],
    companion:['added','string','The path of a file that exports copied, entries and bundled: what a packaged Companion needs of this body. It reads the entry when it starts, and does not start without it. See companion/build.mjs.'],
    look:['own','object','Settings of the look that a new project starts with, on top of the shared ones.'],
    handDetail:['own','object','The same for the skin of the hands.'],
    digits:['own','object','The same for the fingers and toes of each side.'],
    photos:['own','object','Names of places on the photo board beyond Front, Left and Right.']
  },
  // What src/<body>/load.js exports. See bodyCode in src/app/body-code.js.
  code:{
    load:['added','function','load({onProgress}) returns the body. In a page it first offers to download a package that is missing. See ensureModel in src/app/package-install.js.'],
    loadFootStudy:['own','function','Installs the Footsie 2 study fitted to these feet, or throws. It is asked again after an error.']
  },
  // What src/<body>/motion-worker.js exports. The panels and the photo fitting stay out of it,
  // because every baked motion is thrown away when a file that it leads to changes.
  worker:{
    receive:['added','function','receive(input) runs in the worker that bakes motions, where input.body holds only the numbers of a body. It gives the body its functions back, not enumerable, because input is posted on.'],
    enact:['added','function','enact(input) runs in the workers which that one starts, and puts a body into input.body that can be posed.']
  },
  body:{
    engine:['every','string','Its name in the list above.'],
    anchor:['every','object','The positions of the resting body.'],
    triangles:['every','object','Three vertices for each.'],
    jointNames:['every','object','A whole figure uses the MetaHuman names of pelvis, spine, neck, head, limbs, fingers and toes.'],
    parents:['every','object','The parent of each joint, -1 at the root.'],
    vertexCount:['every','number',''],
    indices:['every','object','The triangles once more, over corners that carry texture coordinates.'],
    baseIndex:['every','object','The vertex of each corner.'],
    uv:['every','object','Coordinates of each corner over the whole skin.'],
    tileUV:['added','object','The same over two tiles, the face to the left of .5 and the body to the right.'],
    offsets:['figure','object','Where the weights of each vertex start in jointIds and weights, the strongest first.'],
    jointIds:['figure','object',''],
    weights:['figure','object',''],
    jointBase:['figure','object','The positions of the joints in the resting body, in centimetres.'],
    jointRotation:['figure','object','Their rotations there.'],
    controls:['every','object','The sliders: id, label, group, min, max. Those with an area belong to panels.'],
    poses:['every','object','Its poses by name. A whole figure uses names of MetaHuman poses.'],
    evaluate:['every','function','evaluate(targets, pose, options) returns the posed model. An added body gets the options of MetaHuman and leaves out those it does not know.'],
    regions:['figure','object','How far each vertex belongs to a part, by name: bicep, elbow, forearm, wrist, hand, thigh, calf, gluteus and head.'],
    limbJoints:['own','object','For joints that MetaHuman lacks, the MetaHuman joint of the same limb, by name.'],
    topology:['figure','object','The neighbours of each vertex. See topology in src/math/mesh.js.'],
    contours:['figure','object','How the girths of the sliders are drawn. Entry 2 holds the vertices of both chest tips.'],
    place:['added','function','place(id) returns the vertex at a MetaHuman vertex, for all of bodyPlaces in src/head/places.js, and throws for any other.'],
    createPoser:['added','function','createPoser() returns pose(rest, name, options) with buffers of its own.'],
    packed:['added','function','Numbers of the body that a motion worker needs for receive.'],
    native:['added','object','blendWeights(x, y, size), the weights of the blend pad.'],
    correctives:['added','object','evaluate(angles, turns) sets the turn of each joint. The pose correctives of MetaHuman count the joints of its own skeleton.'],
    nailMask:['own','object','How far each vertex is nail.'],
    digitBody:['own','object','What the finger and toe tools measure instead of the body, where they would misread it: the same skin and joints with hands and feet in the MetaHuman stance. fingerHinges tells there that the knuckles bend by a rule of the body and need no added folds, and neutral is the real resting body.'],
    digitAngles:['own','function','digitAngles(settings, base, pose, amount) returns the angles that the settings of fingers and toes mean on this hand in a pose, as digitAngles in src/extremities/angles.js.'],
    nailBeds:['added','object','The bed of each nail, in the terms of beds in src/extremities/nails.js.'],
    footBinding:['added','function','The fit of the foot anatomy to these feet, or an error that says it is not fitted.'],
    controlFor:['added','function','controlFor(id) returns the slider that stands for a MetaHuman slider, given by its number, where the tool cannot tell.'],
    regionAt:['added','function','regionAt(vertex) returns the part of the body that a click means, by a name in src/app/control-regions.js.'],
    regionControls:['added','object','The ids of the sliders of such a part, by its name.'],
    panels:['added','object','Controls that only this body has. See panels below.'],
    dressed:['own','function','dressed(model) returns a model with its joints where clothes expect them.'],
    dress:['own','function','dress(create, item, model, …) creates a garment on such a model.'],
    cutFrame:['added','function','cutFrame(model, canonical) returns the pose that clothes are cut in.'],
    assemble:['added','function','assemble(rig, {model, portrait, shapes}) returns the rig of a body without a facial skeleton. Its skin(geometry, name) adds the shapes, some of head.mappedExpressions, to a mesh of the export, moved(name) returns how far each shape moves the drawn vertices of that part, for the hair on it, and limitations say what the file lacks. Without the second argument it returns the joints alone.'],
    trimExport:['own','function','trimExport(geometry) takes vertices that are not drawn out of an export.'],
    appearance:['added','object','The skin, which MetaHuman maps do not fit. See appearance below.'],
    portrait:['added','object','The surface that the face, its hair and its eyes are drawn on. See portrait below.'],
    head:['figure','object','The face. See head below.']
  },
  // What evaluate returns. rest is the body before the pose. A body may add fields for its own functions.
  model:{
    positions:['figure','object',''],
    normals:['figure','object',''],
    joints:['figure','object',''],
    rotations:['figure','object',''],
    skin:['figure','object','offsets, jointIds and weights, as on the body.'],
    skinMatrices:['figure','object','Twelve numbers for each joint, which carry the resting skin to the pose.'],
    restPositions:['figure','object',''],
    restJoints:['figure','object',''],
    restRotations:['figure','object',''],
    values:['figure','object','What the sliders measure. An added body lists them by slider id, with height in centimetres, and once more by the numbers that clothes know: 0 height, 1 chest, 4 the waist that clothes sit on, 7 hips.'],
    samples:['figure','object','The loop of each girth as [a, b, c, u, v, w]: three vertices and their shares. Entry 4 is the waist that clothes sit on.'],
    stature:['figure','number','Its height in centimetres.'],
    head:['figure','object','The face on it. See face below.'],
    rest:['figure','object','positions, joints, rotations, values, head, and headProjection, which carries the face from there to the body.']
  },
  // The face of a model, over the MetaHuman head and in the slots of src/head/archive.js.
  face:{
    anchor:['figure','object','The positions of the skin.'],
    teeth:['figure','object',''],
    eyeRight:['figure','object',''],
    eyeLeft:['figure','object',''],
    lashes:['figure','object',''],
    raw:['figure','object','263 channels in the order of the MetaHuman rig.'],
    scale:['figure','number','The size of the head, 1 on the resting body.'],
    dentition:['figure','object','The settings of the teeth.'],
    brows:['own','object','The style of the brows, where the face brings one.'],
    worn:['own','object','What a motion worker needs to play the face, as plain numbers.'],
    lashStyle:['own','string','The kind of lashes, by name.'],
    inspectTeeth:['own','boolean','Whether the lips are parted to look at the teeth.'],
    layout:['figure','object','See layout below.']
  },
  // How the parts of the face are laid out. Faces are triangles over the part, Base its resting positions.
  layout:{
    eyeRight:['figure','object','Faces of the right eye.'],
    eyeLeft:['figure','object',''],
    eyeRightBase:['figure','object',''],
    eyeLeftBase:['figure','object',''],
    teeth:['figure','object','Faces of the teeth, the gums and the tongue.'],
    teethBase:['figure','object',''],
    toothUV:['figure','object','Coordinates of each of their vertices.'],
    jaws:['figure','object','The upper and lower dental frame. See src/head/dental-frame.js.'],
    corridor:['own','number','How dark the teeth get towards the corners of the mouth.'],
    lashBase:['figure','object',''],
    strips:['figure','object','The lash cards. See lash-attachment.js and lash-fibers.js in src/portrait.'],
    stripCounts:['figure','object',''],
    stripTop:['figure','object','Which strips are on an upper lid.'],
    lashAtlas:['own','object','faces, vertex and uv of the lash cards on the lash atlas.'],
    blinkLeft:['figure','number','The channel of raw that closes this eye.'],
    blinkRight:['figure','number','']
  },
  head:{
    controls:['figure','object','The shape sliders of the face.'],
    presets:['figure','object','Whole faces to start from, by id.'],
    nativePresets:['figure','object','More of them, that come with the body.'],
    expressions:['figure','object','Its expression sliders.'],
    expressionPresets:['figure','object','Named expressions.'],
    teethControls:['figure','object','The sliders of the teeth.'],
    rawControls:['figure','object','The channels that expressions drive, by their MetaHuman names.'],
    mappedExpressions:['added','object','The 51 shapes of a game export as {name, channels}, in the order of src/character/expressions.js. The channels are those of rawControls.'],
    gizmos:['figure','object','The handles of the regions: id, label, vertex.'],
    apply:['figure','function','apply(rest, settings, inspectTeeth, preview) puts a face on a resting body.'],
    neutral:['figure','function','neutral(settings) returns the bare shape and throws for settings that no face can wear.'],
    hasIdentity:['figure','function','Whether a saved face can be opened.'],
    measure:['figure','function','measure(model) returns the gauges.'],
    // Sculpt, Transform, Blend and Precision. loadHead in src/head/index.js has the arguments.
    markers:['figure','function','markers(settings) returns the points of Sculpt.'],
    writeLayout:['figure','function','Adds or takes away such a point.'],
    stroke:['figure','function','Drags one.'],
    editRegion:['figure','function','Moves, turns or scales a region.'],
    transformInfo:['figure','function','Where a region stands and how far it can go.'],
    precisionOffset:['figure','function','How far Precision has moved a vertex.'],
    facePreview:['figure','function','What a drag shows until the full shape is ready.'],
    canDetail:['figure','function','Whether a brush may move a vertex.'],
    mirrorVertex:['figure','function','The vertex across.'],
    enablePicking:['figure','function','Prepares picker.'],
    picker:['own','object','What enablePicking leaves here, on every head: query(model, ray, position, nearest) returns the vertex under the pointer.'],
    enableCreator:['figure','function','Prepares the solver behind Sculpt, Transform and Blend.'],
    direct:['figure','boolean','Whether that solver is ready.'],
    place:['added','function','place(id) returns the vertex of the head at a MetaHuman vertex, for all of headPlaces and rightPlaces in src/head/places.js, and throws for any other. mirrorVertex.place is the same function.'],
    offset:['added','number','The vertex of the body where the skin of the head starts.'],
    vertexCount:['added','number','How many vertices that skin has, 24,049 at most.'],
    skin:['added','function','skin(values) returns those of the head from values for every vertex of the body.'],
    skinRanges:['added','object','The vertices of the body that an expression can move, as [start, end] pairs.'],
    mesh:['added','object','The skin of the head alone, over the MetaHuman head: anchor and triangles.'],
    frameVertices:['added','object','Four vertices that tell how a head is held, and by which glasses and caps are turned: one on the left and one on the right side, then two on the midline, the upper one first.'],
    features:['added','object','groups, curves and definition of src/precision/features.js on this head.'],
    lipSeam:['added','object','The upper and lower row of vertices where the lips meet.'],
    player:['added','function','player(model, bodyMoves) plays expressions, as facePlayer in src/motion/face-player.js.'],
    refit:['added','function','refit(body, model) keeps a baked face exact between two keys, as refitPreviewFace in src/motion/preview-face.js.'],
    photos:['own','object','How this head learns a person from photos. See photos below.'],
    previewPose:['own','function','The expressions as MetaHuman rig poses. Without it no face is captured from a video.'],
    previewState:['own','function','What of that a baked motion keeps.'],
    motionTables:['own','function','The tables with which a motion worker plays it.'],
    guarded:['own','object','The triangles that a fold check looks at, when the lips of this head rest pressed together.'],
    cards:['own','object','The faces of the face library, with label, look and thumb.'],
    unlisted:['own','function','Faces a project wears that are on no card, by id.'],
    faceName:['own','function','What to call such a face.'],
    bakeInputs:['own','function','bakeInputs(s) returns more settings that a baked motion depends on. A head needs it whose face takes its shape from settings when a motion plays it. The key of a bake holds the channels, the surface and the size of the head, and no other setting of the face.']
  },
  portrait:{
    anchor:['added','object','The positions of the skin of the head, over the MetaHuman head.'],
    triangles:['added','object',''],
    topology:['added','object','See topology in src/math/mesh.js.'],
    skull:['added','object','Four such vertices of this surface that no expression moves much. The hair follows them.'],
    crown:['added','number','The vertex at the top of the scalp.'],
    earlobe:['added','number','The vertex that a beard grows back to.'],
    head:['added','object','The head above.'],
    onBody:['added','function','onBody(positions) returns those of the whole body with its head on this surface.'],
    lips:['added','object','The upper and lower edge of the lips, from the middle to the left corner.'],
    lids:['added','object','The upper and lower lash line of the right and then the left eye, from the nose outwards.'],
    rims:['added','object','The edges of the lids that touch the eye, in the same order.'],
    eyeOrigins:['added','object','The middle of the right and then the left eye, in millimetres.'],
    wear:['added','function','wear(model) returns {head, positions, skull}: the face of a model on this surface, and where its skin and skull are.'],
    white:['own','object','What the white of the eye is multiplied by.'],
    tearRipple:['own','number','How uneven the line of tears is, 1 on MetaHuman.'],
    lidUnroll:['own','number','How far the shade at the lashes fades as the lid closes.'],
    chinFade:['own','number','How far the fold across the chin fades.']
  },
  appearance:{
    maps:['added','function','How open and how thick the skin is, as an attribute and a response of bytes.'],
    painter:['added','function','Returns paint(look, tint), the colours of the whole skin.'],
    skinTint:['added','function','skinTint(tint) returns the colours of the face with those of the body, in the skin tone painted last.'],
    lipBand:['added','object','Three coordinates per vertex across and along the lips.'],
    features:['own','object','Four masks per vertex: lips, wet, blood and nail.'],
    form:['own','object','Where the skin patterns read each vertex.']
  },
  // Each is a function of the editor that returns controls for that place.
  panels:{
    '3D reference':['added','function','In place of the fit of a MetaHuman head to a mesh.'],
    Shape:['own','function',''],
    Expression:['own','function',''],
    'From a photo':['own','function','Above the expressions.'],
    lips:['own','function','']
  },
  photos:{
    scopes:['added','object','What a photo can change, as [id, label] pairs.'],
    title:['added','string','The hint on that choice.'],
    fit:['added','function','fit(ctx, state, photos, scope, lead, progress) returns {state, info, views, skip} with the fitted person, the text to show, the marks in each photo and the photos left out, or {error}.'],
    placed:['added','function','placed(marks, height) returns the marks to trust, or nothing.'],
    screen:['added','function','screen(width, height, options) returns the target a photo is compared with.'],
    browTarget:['added','function','browTarget(target, photo, frame) returns a stricter target.'],
    skin:['added','function','skin(ctx, pair) returns {measure, look, probe, keep, dispose}, which stand in for the steps of fitColors in src/app/appearance/solve.js.'],
    beard:['added','function','beard(ctx, state, original, pair, data, step) fits the facial hair.']
  }
}
