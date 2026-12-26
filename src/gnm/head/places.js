// Where the parts of a face lie on the published GNM head. Numbers are vertices
// of the published body, on the midline or on the left half.

// The head is one block of the published vertices: its skin, the inside of both
// eyeballs, the lower teeth with their gum, the tongue, the upper teeth and the
// outside of both eyeballs.
export const block={first:19333,skin:12417,
  leftEye:[[31750,385],[36333,386]],rightEye:[[32135,385],[36719,386]],
  lowerTeeth:[32520,1440],tongue:[33960,933],upperTeeth:[34893,1440]}

// The cornea rises above an eyeball within this distance from its line of sight, in metres.
export const corneaRadius=Math.sqrt(42)*.001

// The named places that start out as sculpt handles, with those of `between` below.
export const sculpted={
  lowerLip:24005,upperLip:24085,bridge:23342,forehead:23301,underChin:22894,throat:23239,occiput:22521,upperNape:25994,nape:25988,
  lowerLipContour:24028,smileLine:23179,outerCorner:24319,innerCorner:24332,upperLid:20508,earlobe:21848,malar:20807,
  innerBrow:20867,browTail:20679,browArch:20890,foreheadSide:21614,jawAngle:21645,midCheek:21236,chinSide:22983,
  upperLipContour:24039,mouthCorner:24001,lipLine:24074,outerLidFold:20472,innerLidFold:20456,lowerLid:20371,lowerHelix:21735,
  upperHelix:21797,nasalRoot:23109,zygomaticArch:23058,cranialSide:23531,jawLine:23250,nostrilWing:19821,neckSide:19670,
  lipSeal:26027,glabella:20320,crown:26015,chinPoint:23230,noseTip:26035,noseBase:26053,tragus:22356,noseSidewall:20004,
  temple:24436,occipitalSide:22528
}
// All named places. See headPlaces in src/head/places.js.
export const sites={
  ...sculpted,upperLipSeal:24011,outerCanthus:20392,innerCanthus:25538,innerLashLine:19953,upperLashLine:20513,
  outerLashLine:20520,innerLowerRim:20401,outerLowerRim:20374,foreheadCurve:23303,browRidge:23107,dorsum:23319,nostrilRim:23425,
  wingBase:23384,cupidsBow:24018,bowPeak:24041,lowerLipEdge:24003,chinFold:23514,dimple:23440,cheekMiddle:20034,
  cheekContour:21956,jawEdge:21259,jawSlope:23379,chinCurve:22989,chinBase:23226
}

// The handle of each region, and points between the named places.
export const handles={nose:23320,mouth:26026,chin:23518,ear_L:21753,eye_L:24223,cheek_L:20929,skullBack:26005,skullSide_L:22278,
  forhead_L:20663,forheadTop:23314,cheekbone_L:20885,jaw_L:21253,jaw:26022,skullTop:26016}
export const between={
  'Upper cheek':20022,'Under eye':24188,'Lower cheek':24584,'Temple hollow':22009,'Mid forehead':20289,'Upper forehead':23213,
  'Hairline side':20276,'Jaw corner':21965,'Mid brow':20309,'Lid crease':24202,'Nose side':23164,'Below mouth corner':23411,
  'Chin corner':22947,'Jaw middle':23695,'Throat top':19375,'Neck front':19620,'Neck back':22578,'Crown side':22669,
  'Back of head':26008,'Front of crown':23603,'Cheek side':23273,'Lip peak':23939,'Ear root':24390,'Ear rim':21793,
  'Behind ear':22103,'Lower lip side':24126,'Chin front':23523,'Nose underside':26033
}

// Published vertices along the left lid rims, nasal to temporal.
export const rims=[
  [25538,19906,19953,20388,20387,20625,20505,20506,20513,20508,20509,20512,20379,20520,20377,20378,20389,20392],
  [19896,19889,20365,20366,20401,20402,20369,20370,20371,20372,20373,20374,20375,20376,19777,19776]
]
// The outer edge of the lids, where the lashes grow, and the inner edge along the
// eyeball, nasal to temporal. Between the two lies the wet margin.
export const lashLines=[
  [19912,19950,20630,20629,20628,20626,20627,20513,20514,20510,20511,20519,20518,20515,20644,20645,19924],
  [19962,19961,19959,19957,19955,19952,19948,19946,19944,19938,19936,19934,19932,19929,24614,19923]
]
export const waterlines=[
  [19896,19899,19902,19905,19906,19953,20388,20387,20386,20385,20384,20383,20382,20381,20380,20379,20377,20378,20389,20392],
  [19896,19893,19890,19889,19964,20365,20366,20367,20368,20369,20370,20371,20372,20373,20374,20375,20376,19777,19776,20391]
]
// The midline and left half of the line where the lips meet.
export const seam=[26027,24012,24062,24059,24065,24069,24072,24074,24057,24053,24051,24047,23996]

// Contact lines just inside the lips, midline to corner.
export const contact={
  upper:[24011,24010,24061,24060,24066,24068,24071,24075,24056,24054,24050,24048,24044],
  lower:[26026,24009,24064,24063,24067,24070,24073,24076,24058,24055,24052,24049,24046]
}
// The border between lip and skin, midline to corner.
export const vermilion={upper:[24018,24041,24039,24040,24026,24024,24001],lower:[24003,24019,24028,24030,24034,24036,24001]}
// Gum near the last teeth and above or below the front pair, where the arches
// are carried: left, right, front.
export const arches={upper:[35285,35989,35602],lower:[32759,33498,33051]}

// The editor's face fields are written for one reference face, in millimetres
// with height relative to 1.6 m. These points lie at the same feature there.
export const reference=[
  [24018,0,-56,126],[24041,6.2,-55,126.5],[24039,12,-56.6,124],[24040,14.3,-57.4,122.5],[24026,18.4,-59.4,119],[24024,21.4,-61.2,116],
  [24003,0,-74,124],[24019,6.6,-73.8,123],[24028,12,-73,121],[24030,16.2,-71.6,118],[24034,19.6,-70.2,115.4],[24036,22.4,-68.6,112.6],
  [24001,26,-64.3,111.4],
  [26035,0,-28,139],[23319,0,-20.5,138],[23342,0,-14,134.5],[23109,0,12,116],[20318,0,20,118.5],[26053,0,-39.2,125.5],[26033,0,-37,131],
  [22999,17,-32,123],[22707,19.6,-31,116],[21323,9.2,-35.4,125],[19803,9.6,-37.4,120],[23384,18.6,-36.4,112.5],[20004,10.6,-10,117.5],
  [23514,0,-81,118.6],[23523,0,-94,118.4],[23230,0,-105,110],[22892,0,-111,86],[23239,0,-118,66],
  [20067,55,-82,53],[23695,46,-91,63],[23250,37,-95,84],[22982,22,-99.5,103],
  [20807,51,-21,100],[20926,43,-46,105],[20022,32,-21,107.6],[23179,27,-47,112.5],[20890,38.5,28,108],[20867,12.4,25.4,115.4],[20679,55,21,93]
]
