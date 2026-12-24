// Google's landmark model names a vertex for each of its marks but puts the mark a little
// beside it: about a tenth of the width of an eye inside its corners, and towards the
// middle of an open eye. aside tells in hundredths of a millimetre where each mark lies, in
// the order of the model, and lean how far marks on a lid follow the other lid. Both were
// measured on 576 pictures of the GNM head with known shapes, expressions and cameras, and
// around the eyes on Google's twelve sample photos too. Another landmark model needs
// another measurement.
import marks from './marks.json' with {type:'json'}

export const beside={aside:Float64Array.from(marks.aside,v=>1e-5*v),lean:marks.lean}
