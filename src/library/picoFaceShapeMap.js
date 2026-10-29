/**
 * Pico face blend shapes (ARKit names, BlendShapeIndex 0–51) → WebXR keys
 * the VRM face driver already understands.
 * Left/right follow the face, not a mirror. The driver mirrors later.
 */
const PICO_TO_WEBXR = {
  EyeBlink_L: ['eyes_closed_left'],
  EyeBlink_R: ['eyes_closed_right'],
  EyeSquint_L: ['lid_tightener_left'],
  EyeSquint_R: ['lid_tightener_right'],
  EyeWide_L: ['upper_lid_raiser_left'],
  EyeWide_R: ['upper_lid_raiser_right'],
  EyeLookDown_L: ['eyes_look_down_left'],
  EyeLookDown_R: ['eyes_look_down_right'],
  EyeLookUp_L: ['eyes_look_up_left'],
  EyeLookUp_R: ['eyes_look_up_right'],
  EyeLookIn_L: ['eyes_look_right_left'],
  EyeLookIn_R: ['eyes_look_left_right'],
  EyeLookOut_L: ['eyes_look_left_left'],
  EyeLookOut_R: ['eyes_look_right_right'],
  BrowInnerUp: ['inner_brow_raiser_left', 'inner_brow_raiser_right'],
  BrowDown_L: ['brow_lowerer_left'],
  BrowDown_R: ['brow_lowerer_right'],
  BrowOuterUp_L: ['outer_brow_raiser_left'],
  BrowOuterUp_R: ['outer_brow_raiser_right'],
  NoseSneer_L: ['nose_wrinkler_left'],
  NoseSneer_R: ['nose_wrinkler_right'],
  JawOpen: ['jaw_drop'],
  JawForward: ['jaw_thrust'],
  JawLeft: ['jaw_sideways_left'],
  JawRight: ['jaw_sideways_right'],
  MouthSmile_L: ['lip_corner_puller_left'],
  MouthSmile_R: ['lip_corner_puller_right'],
  MouthFrown_L: ['lip_corner_depressor_left'],
  MouthFrown_R: ['lip_corner_depressor_right'],
  MouthPucker: ['lip_pucker_left', 'lip_pucker_right'],
  MouthFunnel: [
    'lip_funneler_left_top',
    'lip_funneler_right_top',
    'lip_funneler_left_bottom',
    'lip_funneler_right_bottom',
  ],
  MouthClose: ['lips_toward'],
  MouthLowerDown_L: ['lower_lip_depressor_left'],
  MouthLowerDown_R: ['lower_lip_depressor_right'],
  MouthUpperUp_L: ['upper_lip_raiser_left'],
  MouthUpperUp_R: ['upper_lip_raiser_right'],
  MouthStretch_L: ['lip_stretcher_left'],
  MouthStretch_R: ['lip_stretcher_right'],
  MouthPress_L: ['lip_pressor_left'],
  MouthPress_R: ['lip_pressor_right'],
  MouthDimple_L: ['dimpler_left'],
  MouthDimple_R: ['dimpler_right'],
  MouthLeft: ['mouth_left'],
  MouthRight: ['mouth_right'],
  MouthRollUpper: ['lip_suck_left_top', 'lip_suck_right_top'],
  MouthRollLower: ['lip_suck_left_bottom', 'lip_suck_right_bottom'],
  CheekPuff: ['cheek_puff_left', 'cheek_puff_right'],
  CheekSquint_L: ['cheek_raiser_left'],
  CheekSquint_R: ['cheek_raiser_right'],
}

export function picoFaceWeightsLookLikePico(weights) {
  if (!weights || typeof weights !== 'object') return false
  return Object.keys(weights).some((key) => Object.prototype.hasOwnProperty.call(PICO_TO_WEBXR, key))
}

/**
 * @param {Record<string, number>} weights
 * @returns {Record<string, number>}
 */
export function picoFaceWeightsToWebXr(weights) {
  /** @type {Record<string, number>} */
  const out = {}
  if (!weights || typeof weights !== 'object') return out
  for (const [name, raw] of Object.entries(weights)) {
    const n = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(n)) continue
    const targets = PICO_TO_WEBXR[name]
    if (!targets) continue
    for (const key of targets) out[key] = n
  }
  return out
}
