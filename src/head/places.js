import {HEAD} from './archive.js'

// The tools name a place on the body by its vertex on the MetaHuman mesh. A body, a head or
// the mirror of a head on another mesh answers place(id): which of its own vertices lies there.
export function placed(owner,id){
  if(!owner?.placeTable)return owner?.place?.(id)??id
  const own=owner.placeTable[id]
  if(own===undefined)throw Error('This worker did not receive the place '+id+' of the head.')
  return own
}
// The skin of the head in an array that holds a value of every vertex of the body.
export function headSkin(body,array){
  const {skin,placeTable,skinRanges}=body.head??{}
  return skin?.(array)??(placeTable?array.subarray(3*skinRanges[0][0],3*skinRanges[0][1]):array)
}
// The mesh that those numbers count on.
export const headMesh=body=>body.head?.mesh??body
// The vertices of a body that a facial expression can move, as ranges.
export const headRanges=body=>body.head?.skinRanges??[[0,HEAD]]

// Every place that a tool asks a head for, on the midline or on the left half,
export const headPlaces={
  lowerLip:2879,upperLip:2909,bridge:2935,forehead:2949,underChin:2982,throat:2988,occiput:3022,upperNape:3027,
  nape:3033,lowerLipContour:3121,smileLine:3667,outerCorner:3891,innerCorner:4019,upperLid:4050,earlobe:4384,
  malar:5111,innerBrow:5117,browTail:5118,browArch:5120,foreheadSide:5239,jawAngle:5339,midCheek:5369,chinSide:5542,
  upperLipContour:6099,mouthCorner:6135,lipLine:6405,outerLidFold:7518,innerLidFold:7547,lowerLid:7636,
  lowerHelix:8020,upperHelix:8143,nasalRoot:9819,zygomaticArch:9921,cranialSide:10731,jawLine:10985,nostrilWing:11424,
  neckSide:11754,lipSeal:12691,upperLipSeal:2905,glabella:16044,crown:16642,chinPoint:16958,noseTip:17088,noseBase:17148,tragus:22111,
  noseSidewall:22588,temple:23051,occipitalSide:23251,outerCanthus:3896,innerCanthus:4009,innerLashLine:4032,
  upperLashLine:3988,outerLashLine:3913,innerLowerRim:3952,outerLowerRim:3899,foreheadCurve:2947,browRidge:2943,
  dorsum:17064,nostrilRim:7171,wingBase:11233,cupidsBow:12104,bowPeak:6155,lowerLipEdge:12071,chinFold:15046,
  dimple:7260,cheekMiddle:9318,cheekContour:10376,jawEdge:23185,jawSlope:23430,chinCurve:10895,chinBase:2977
}
// and those that a tool asks for on the right half too.
export const rightPlaces={outerCorner:820,outerCanthus:825,innerCanthus:938,jawAngle:2268,mouthCorner:12074,upperHelix:14121,
  zygomaticArch:15919,cranialSide:16739,nostrilWing:17468,tragus:19098}
// Every place that the survey and the photo fit ask a body for, left before right.
export const bodyPlaces={
  acromion:[46780,39161],elbow:26964,stylion:25553,fingertip:24306,crest:[41128,33555],rib:[40880,33315],spine:[48089,51892],
  bust:[46826,50629],thighTop:24096,symphysis:45500,suprasternal:2990,trochanter:49417,knee:47818,innerAnkle:42178,outerAnkle:26581,
  surveyGlabella:2945,underChin:2982,noseTip:17088,chinBase:2977,upperLipSeal:2905,upperLid:4050,
  // Three strips from the nape down between the shoulder blades, and the slope of the trapezius on both sides.
  back:[[3033,3032,3028,3035,6044,6022,17993,17613,40768,31634,31647],[5854,5839,11557,5919,24006,24005,23972,23786,47485,50594,50606],
    [2783,2768,17603,2848,20993,20992,20959,20773,51288,54397,54409]],
  trapezius:[[11547,5964,5962],[17592,3014,3012]]
}

// A worker receives numbers and none of the functions of a body. Every body that is posted to one
// goes through here, so that placed and headSkin give the same answers there.
export const packHead=({place,skinRanges,frameVertices})=>({skinRanges,frameVertices,
  placeTable:Object.fromEntries([headPlaces,rightPlaces].flatMap(Object.values).map(id=>[id,place(id)]))})
export const packBody=({triangles,jointNames,head})=>({triangles,jointNames,...(head?.place&&{head:packHead(head)})})
