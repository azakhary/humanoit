// Expression channels of the GNM head. They carry the names the editor's expression
// list, gaze and performance tools already use. Each one is a mix of the named
// actions Google publishes for this head and the fields drawn in fields.js.
// 'upper' and 'lower' keep the part of an action on that side of the lips or lids.
const sided=[
  ['browRaiseIn',['inner_brow_raiser',1.2]],
  ['browRaiseOuter',['outer_brow_raiser',1.2]],
  ['browDown',['brow_lowerer',.9]],
  ['browLateral',['browGather',1]],
  ['eyeBlink',['eyes_closed',1]],
  ['eyeWiden',['upper_lid_raiser',1.25]],
  ['eyeSquintInner',['lid_tightener',1]],
  ['eyeCheekRaise',['cheek_raiser',1]],
  ['eyeRelax',['eyes_closed',.3,'upper']],
  ['eyeLowerLidUp',['lid_tightener',.8,'lower']],
  ['eyeLookLeft',['eyes_look_left',1]],
  ['eyeLookRight',['eyes_look_right',1]],
  ['eyeLookDown',['eyes_look_down',1],['eyes_closed',.3,'upper']],
  ['eyeLookUp',['eyes_look_up',1],['upper_lid_raiser',1]],
  ['noseWrinkle',['nose_wrinkler',1]],
  ['noseNostrilDilate',['nostrilFlare',1]],
  ['mouthCornerPull',['lip_corner_puller',.76]],
  ['mouthDimple',['dimpler',1]],
  ['mouthCornerDepress',['lip_corner_depressor',1.2]],
  ['mouthStretch',['lip_stretcher',1]],
  ['mouthUpperLipRaise',['upper_lip_raiser',.9]],
  ['mouthLowerLipDepress',['lower_lip_depressor',.9]],
  ['mouthLipsPurseU',['lip_pucker',1,'upper']],
  ['mouthLipsPurseD',['lip_pucker',1,'lower']],
  ['mouthFunnelU',['lip_funneler_*t',1]],
  ['mouthFunnelD',['lip_funneler_*b',1]],
  ['mouthLipsRollInU',['lip_suck_*t',1]],
  ['mouthLipsRollInD',['lip_suck_*b',1]],
  ['mouthLipsPress',['lip_pressor',1]],
  ['mouthLipsTighten',['lip_tightener',1]],
  ['mouthCheekBlow',['cheek_puff',.8]],
  ['mouthCheekSuck',['cheek_suck',1]],
  ['mouthCornerUp',['mouthCornerUp',1]],['mouthCornerDown',['mouthCornerDown',1]],
  ['mouthCornerWide',['mouthCornerWide',1]],['mouthCornerNarrow',['mouthCornerNarrow',1]],
  ['mouthLipsThinU',['mouthLipsThinU',1]],['mouthLipsThinD',['mouthLipsThinD',1]],
  ['mouthLipsThickU',['mouthLipsThickU',1]],['mouthLipsThickD',['mouthLipsThickD',1]],
  ['mouthUpperLipRollOut',['mouthUpperLipRollOut',1]],
  // How much of the opening each third of the mouth holds shut, from the corner in.
  ['mouthLipsSticky*Ph1'],['mouthLipsSticky*Ph2'],['mouthLipsSticky*Ph3']
]
const single=[
  ['jawOpen',['jaw_drop',1]],['jawLeft',['jaw_sideways_left',1]],['jawRight',['jaw_sideways_right',1]],['jawFwd',['jaw_thrust',1]],
  ['jawChinRaiseD',['chin_raiser_b',1]],['jawChinRaiseU',['chin_raiser_t',1]],
  ['mouthLeft',['mouth_left',1]],['mouthRight',['mouth_right',1]],['mouthLipsTogether'],['mouthUp',['mouthUp',1]],
  ['tongueOut',['tongue_out',1]],['tongueLeft',['tongue_left',1]],['tongueRight',['tongue_right',1]],
  ['tongueUp',['tongue_up',1]],['tongueDown',['tongue_down',1]]
]
const named=(name,side)=>name.includes('*')?name.replace('*',side):name+side
export const channelActions=Object.fromEntries([
  ...sided.flatMap(([name,...actions])=>[['L','_l'],['R','_r']].map(([side,suffix])=>[named(name,side),
    actions.map(([action,amount,part])=>[action.includes('*')?action.replace('*',suffix[1]):action+suffix,amount,part])])),
  ...single.map(([name,...actions])=>[name,actions])
])
export const channels=Object.keys(channelActions)
export const channelIndex=Object.fromEntries(channels.map((name,i)=>[name,i]))
// The side of a channel is the last letter of its name.
export const sides=['L','R']
