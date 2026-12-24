// What a packaged Companion needs of GNM. companion/build.mjs copies these files, bundles these
// entries and refuses any other file of ours that they import.
export const copied=['src/gnm/engine.js','services/gnm-source.mjs','services/gnm-install.mjs','services/gnm-worker.mjs','public/licenses/GNM.txt']
export const entries=['services/gnm-convert.mjs','services/gnm-landmarks.mjs']
export const bundled=[
  ...['gnm-source','gnm-expressions','gnm-people','character-maps/bake'].map(name=>'services/'+name+'.mjs'),
  'src/math/mesh.js','src/gnm/foot-asset.json',
  ...['format','mesh','refine','layout'].map(name=>'src/gnm/'+name+'.js'),
  ...['tables','components','layout','places','chart','makeup-chart','regions','channels','eigen','open-eyes','eye-form','cheek-form'].map(name=>'src/gnm/head/'+name+'.js'),
  ...['cholesky','people','person','places'].map(name=>'src/gnm/likeness/'+name+'.js')
]
