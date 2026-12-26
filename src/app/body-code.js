// The code of an added body, which src/<body>/load.js exports. bodies.js must not lead to it:
// launchers read that file, and their bundlers follow every import they can see.
export const bodyCode=engine=>import(`../${engine}/load.js`)
