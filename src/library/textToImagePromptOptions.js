/**
 * Text-to-image (Krea 2) prompt modifiers — appended to the user's subject prompt.
 */

import {
  HEAD_TRACK,
  normalizeHeadTrack,
} from './avatarPipelineCatalog.js';

export const TEXT_TO_IMAGE_VIEW_OPTIONS = [
  { id: '', label: 'Any view' },
  { id: 'front', label: 'Front view' },
  { id: 'back', label: 'Back view' },
  { id: 'side_left', label: 'Side view (left)' },
  { id: 'side_right', label: 'Side view (right)' },
  { id: 'top', label: 'Top view' },
  { id: 'bottom', label: 'Bottom view' },
];

/** Orthographic turnaround used for Studio → Pixal3D multi-view (primary = front). */
export const STUDIO_ORTHOGRAPHIC_VIEW_IDS = Object.freeze([
  'front',
  'back',
  'side_left',
  'side_right',
  'top',
  'bottom',
]);

export const DEFAULT_TEXT_TO_IMAGE_PROMPT_OPTIONS = {
  remove_background: false,
  full_body: false,
  t_pose: false,
  a_pose: false,
  creature_rig_ready: false,
  head_forward: false,
  tail_clear: false,
  standing_pose: false,
  /** Open mouth / jaw-drop bias for face-visible character shots. */
  mouth_open: false,
  /** Neck-down body for Phase 5 template_wrap / composable avatar body. */
  headless_body: false,
  /** Isolated garment / accessory (no full body) for Appearance slots. */
  isolated_garment: false,
  /** Garment worn on a T-pose mannequin (Chest/Legs/Hands/Shoes/Waist). */
  worn_tpose_garment: false,
  /** Humanoid presentation: '' | 'male' | 'female'. */
  character_gender: '',
  /** GNM IdentitySampler ethnicity: '' | middle_eastern | asian | white | black. */
  character_ethnicity: '',
  /**
   * Body composition / silhouette bias for humanoid prompts.
   * '' | skinny | slim | athletic | curvy | muscular | chubby | fat | plus_size |
   * stocky | lanky | petite | average | skeletal | zombie
   */
  body_composition: '',
  /** Optional height in centimeters (null = omit). */
  body_height_cm: null,
  /** Optional weight in kilograms (null = omit). */
  body_weight_kg: null,
  /**
   * Humanoid wrap head track (same pipeline as Body+Cloth / template_wrap):
   * meshmonk | arc2avatar | both | none — see HEAD_TRACK in avatarPipelineCatalog.
   */
  head_track: HEAD_TRACK.MESHMONK,
  /**
   * MeshMonk likeness mesh source:
   * auto (selfie if uploaded, else body ROI) | selfie | body_roi
   */
  likeness_source: 'auto',
  /**
   * Optional complexion fragment from Face selfie swatch (Body+Cloth).
   * Ephemeral — set by Studio executor / preview when a selfie is present.
   */
  skin_tone_phrase: '',
  /** Optional #rrggbb from selfie face swatch (for UI / debug). */
  skin_tone_hex: '',
  camera_view: '',
  all_orthographic_views: false,
};

/** MeshMonk face_likeness source (selfie MediaPipe vs AIGC body head crop). */
export const LIKENESS_SOURCE_OPTIONS = Object.freeze([
  {
    id: 'auto',
    label: 'Auto',
    title: 'Use selfie for Likeness when uploaded; otherwise crop body mesh head ROI',
  },
  {
    id: 'selfie',
    label: 'Selfie',
    title: 'Face mesh from the Face selfie upload (same photo as 3DGSavatar)',
  },
  {
    id: 'body_roi',
    label: 'Body ROI',
    title: 'Crop top of the body mesh (weak on neck-open Body+Cloth)',
  },
]);

export function normalizeLikenessSource(value) {
  const id = String(value || '').trim().toLowerCase();
  if (id === 'selfie' || id === 'body_roi' || id === 'auto') return id;
  return 'auto';
}

/** Male / female presentation for humanoid text-to-image. */
export const TEXT_TO_IMAGE_GENDER_OPTIONS = Object.freeze([
  { id: '', label: 'Any' },
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' },
]);

/**
 * GNM IdentitySampler ethnicity classes (API ids unchanged).
 * Chip labels use region-style wording (African / European / Asian / Middle Eastern).
 */
export const TEXT_TO_IMAGE_ETHNICITY_OPTIONS = Object.freeze([
  { id: '', label: 'Any' },
  { id: 'asian', label: 'Asian' },
  { id: 'black', label: 'African' },
  { id: 'white', label: 'European' },
  { id: 'middle_eastern', label: 'Middle Eastern' },
]);

/** Humanoid body composition / silhouette chips. */
export const TEXT_TO_IMAGE_BODY_COMPOSITION_OPTIONS = Object.freeze([
  { id: '', label: 'Any', title: 'No body-composition bias' },
  { id: 'skinny', label: 'Skinny', title: 'Very thin, low body fat, narrow frame' },
  { id: 'slim', label: 'Slim', title: 'Lean and slender without looking gaunt' },
  { id: 'athletic', label: 'Athletic', title: 'Fit, toned muscle, sporty proportions' },
  { id: 'muscular', label: 'Muscular', title: 'Heavily muscled, defined physique' },
  { id: 'curvy', label: 'Curvy', title: 'Hourglass / soft curves, fuller hips and chest' },
  { id: 'chubby', label: 'Chubby', title: 'Soft midsection, rounded limbs' },
  { id: 'fat', label: 'Fat', title: 'High body fat, heavyset silhouette' },
  { id: 'plus_size', label: 'Plus-size', title: 'Plus-size body, full figure' },
  { id: 'stocky', label: 'Stocky', title: 'Short-to-average, thick solid build' },
  { id: 'lanky', label: 'Lanky', title: 'Tall and thin with long limbs' },
  { id: 'petite', label: 'Petite', title: 'Small frame, shorter stature bias' },
  { id: 'average', label: 'Average', title: 'Typical balanced adult proportions' },
  { id: 'skeletal', label: 'Skeletal', title: 'Emaciated, bone-visible, extreme thinness' },
  { id: 'zombie', label: 'Zombie', title: 'Undead / decaying gaunt body' },
]);

/** Quick height presets (cm) for stature chips. */
export const TEXT_TO_IMAGE_STATURE_PRESETS = Object.freeze([
  { id: 'short', label: 'Short', cm: 155, title: '~155 cm (5′1″)' },
  { id: 'average', label: 'Average', cm: 170, title: '~170 cm (5′7″)' },
  { id: 'tall', label: 'Tall', cm: 185, title: '~185 cm (6′1″)' },
  { id: 'very_tall', label: 'Very tall', cm: 200, title: '~200 cm (6′7″)' },
]);

const BODY_COMPOSITION_IDS = new Set(
  TEXT_TO_IMAGE_BODY_COMPOSITION_OPTIONS.map((o) => o.id).filter(Boolean),
);

/**
 * Defaults for single-image Studio → TRELLIS.2 (mesh-ready framing, one camera).
 */
export const STUDIO_MESH_READY_TEXT_TO_IMAGE_OPTIONS = {
  remove_background: true,
  full_body: true,
  t_pose: true,
  a_pose: false,
  creature_rig_ready: false,
  head_forward: false,
  tail_clear: false,
  standing_pose: false,
  camera_view: 'front',
  all_orthographic_views: false,
};

/**
 * Defaults for orthographic turnaround → Pixal3D multi-view (6 views, shared seed).
 */
export const STUDIO_MULTIVIEW_TEXT_TO_IMAGE_OPTIONS = {
  remove_background: true,
  full_body: true,
  t_pose: true,
  a_pose: false,
  creature_rig_ready: false,
  head_forward: false,
  tail_clear: false,
  standing_pose: false,
  camera_view: 'front',
  all_orthographic_views: true,
};

/**
 * Quadruped / creature image → Mesh2Motion creature template auto-rig.
 * Side profile, head along body axis, tail clear of hind legs.
 */
export const STUDIO_CREATURE_MESH_READY_TEXT_TO_IMAGE_OPTIONS = {
  remove_background: true,
  full_body: true,
  t_pose: false,
  a_pose: false,
  creature_rig_ready: true,
  head_forward: true,
  tail_clear: true,
  standing_pose: true,
  headless_body: false,
  isolated_garment: false,
  camera_view: 'side_left',
  all_orthographic_views: false,
};

/**
 * Neck-open humanoid body for Studio → TRELLIS.2 → template_wrap (head attach region).
 */
export const STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS = {
  remove_background: true,
  full_body: true,
  t_pose: true,
  a_pose: false,
  creature_rig_ready: false,
  head_forward: false,
  tail_clear: false,
  standing_pose: false,
  headless_body: true,
  isolated_garment: false,
  camera_view: 'front',
  all_orthographic_views: false,
};

/**
 * Body+Cloth "Generated image" preview — fully clothed T-pose figure (not for mesh).
 */
export const STUDIO_GARBED_BODY_TEXT_TO_IMAGE_OPTIONS = {
  remove_background: true,
  full_body: true,
  t_pose: true,
  a_pose: false,
  creature_rig_ready: false,
  head_forward: false,
  tail_clear: false,
  standing_pose: false,
  headless_body: false,
  isolated_garment: false,
  camera_view: 'front',
  all_orthographic_views: false,
};

/**
 * Isolated clothing / accessory for Appearance `appearance_component` slot fit.
 * Prefer true product isolation for Head/Neck; use worn T-pose for limb/torso slots
 * via STUDIO_GARMENT_WORN_TPOSE_OPTIONS.
 */
export const STUDIO_GARMENT_TEXT_TO_IMAGE_OPTIONS = {
  remove_background: true,
  full_body: false,
  t_pose: false,
  a_pose: false,
  creature_rig_ready: false,
  head_forward: false,
  tail_clear: false,
  standing_pose: false,
  headless_body: false,
  isolated_garment: true,
  worn_tpose_garment: false,
  camera_view: 'front',
  all_orthographic_views: false,
};

/** Chest / Legs / Hands / Shoes / Waist — mannequin must be T-pose for bone fit. */
export const STUDIO_GARMENT_WORN_TPOSE_OPTIONS = {
  remove_background: true,
  full_body: true,
  t_pose: true,
  a_pose: false,
  creature_rig_ready: false,
  head_forward: false,
  tail_clear: false,
  standing_pose: false,
  headless_body: false,
  isolated_garment: false,
  worn_tpose_garment: true,
  camera_view: 'front',
  all_orthographic_views: false,
};

/** Slots that need a T-pose mannequin (vs isolated product for Head/Neck). */
export const APPEARANCE_SLOTS_NEED_WORN_TPOSE = new Set([
  'Chest',
  'Legs',
  'Hands',
  'Shoes',
  'Waist',
  'Body',
]);

/**
 * @param {string} [slot]
 * @param {{ body_composition?: string, character_gender?: string }} [physique]
 * @returns {object}
 */
export function studioGarmentTextToImageOptionsForSlot(slot, physique = {}) {
  const s = String(slot || '').trim();
  if (APPEARANCE_SLOTS_NEED_WORN_TPOSE.has(s)) {
    const opts = {
      ...STUDIO_GARMENT_WORN_TPOSE_OPTIONS,
      body_composition: physique.body_composition || '',
      character_gender: physique.character_gender || '',
    };
    // Slot tag so buildTextToImagePrompt can append Hands / Legs / Shoes cues.
    opts.appearance_slot = s;
    return opts;
  }
  return { ...STUDIO_GARMENT_TEXT_TO_IMAGE_OPTIONS, appearance_slot: s };
}

const VIEW_PROMPT_FRAGMENTS = {
  front: 'front view, facing camera, orthographic',
  back: 'back view, rear orthographic angle',
  side_left: 'left side profile view, orthographic',
  side_right: 'right side profile view, orthographic',
  top: 'top-down orthographic view, bird eye angle',
  bottom: 'bottom-up orthographic view, worm eye angle',
};

const T_POSE_FRAGMENT =
  'T-pose, arms extended horizontally to the sides, legs straight';
const A_POSE_FRAGMENT =
  'A-pose, arms slightly angled down from horizontal, legs straight';

/** Full creature auto-rig framing (quadruped / animal). */
const CREATURE_RIG_READY_FRAGMENT =
  'quadruped rest pose for 3D auto-rigging, standing on all four legs, ' +
  'body parallel to the ground, spine straight along the body length, ' +
  'neutral calm stance, no sitting, no curling, no jumping';

const HEAD_FORWARD_FRAGMENT =
  'head facing forward in the same direction as the body and spine ' +
  '(not turned toward camera, not looking over the shoulder), ' +
  'snout aligned with the spine axis, ears upright';

const TAIL_CLEAR_FRAGMENT =
  'tail extended straight behind the body, clearly separated from the hind legs ' +
  '(not tucked, not between the legs, not touching the haunches)';

const STANDING_POSE_FRAGMENT =
  'legs planted under the body with clear separation between front and hind limbs, ' +
  'paws on the ground, weight evenly distributed';

/** Face-visible mouth open — useful for jaw / lip-sync mesh readiness. */
const MOUTH_OPEN_FRAGMENT =
  'mouth open, lips parted, jaw slightly dropped, teeth or oral cavity visible, ' +
  'not closed mouth, not pressed lips';

const MULTIVIEW_CONSISTENCY_FRAGMENT =
  'character turnaround sheet, identical character identity outfit colors and proportions across all views, even studio lighting, no dramatic cinematic shadows';

/**
 * Skin-tight base undergarments for neck-open / Blender body meshes.
 * Outerwear stays in Appearance slots; body mesh is never fully bare or street-clothed.
 * @param {''|'male'|'female'} gender
 */
export function headlessBodyUnderwearFragment(gender = '') {
  const g = normalizeCharacterGender(gender);
  if (g === 'male') {
    return (
      'wearing only skin-tight male boxer briefs (fitted underwear covering hips and groin), ' +
      'NO shirt NO pants NO shorts over the briefs NO socks NO shoes NO outerwear NO jacket NO costume'
    );
  }
  if (g === 'female') {
    return (
      'wearing only a skin-tight tube bra and skin-tight women\'s briefs (fitted underwear), ' +
      'NO shirt NO pants NO dress NO skirt NO socks NO shoes NO outerwear NO jacket NO costume'
    );
  }
  return (
    'wearing only modest skin-tight briefs as base underwear, ' +
    'NO shirt NO pants NO socks NO shoes NO outerwear NO jacket NO costume'
  );
}

/**
 * Relaxed open hand from the eagle, boar, and dragon T-pose references (2026-10-26).
 * Each digit stays visible so image-to-3D does not fuse the fingers into one shape.
 */
const RELAXED_OPEN_HAND_POSE =
  'relaxed open hands at the ends of the outstretched arms, ' +
  'each finger separately visible, a clear gap between every finger so no two fingers touch or overlap, ' +
  'fingers gently curved in a natural rest, thumb held out away from the index finger, ' +
  'the hand turned so the gaps between the fingers can be seen, ' +
  'NOT a fist, NOT fingers pressed together, NOT an edge-on hand';

/** That relaxed hand, plus a nail on each digit. Repeated at the end of the neck-open prompt. */
const HEADLESS_HAND_DETAIL =
  `${RELAXED_OPEN_HAND_POSE}, ` +
  'five separate digits on each hand, NOT fused into one shape, ' +
  'a short human fingernail on the thumb and on every finger of both hands';

/**
 * Neck-open (underwear) body hand pose. Same wording as the clothed preview.
 */
const HEADLESS_BODY_HAND_POSE = HEADLESS_HAND_DETAIL;

/** Neck-down body: leave open collar for head stitch / template_wrap. */
const HEADLESS_BODY_FRAGMENT =
  'neck-down full body ONLY from collarbones to feet, ' +
  'NO HEAD whatsoever, no skull, no face, no hair, no ears, head completely omitted and cropped away, ' +
  'open neck stump with blank flat collar region for attaching a separate 3D head, ' +
  'humanoid template proportions, clean neck stump ending at the shoulders, ' +
  'strict T-pose: BOTH arms fully extended horizontally straight out to the left and right at shoulder height, ' +
  'hands far from the torso, NOT crossed arms, NOT folded arms, NOT arms in front of chest, ' +
  'NOT arms down, NOT A-pose, NOT hands on hips, ' +
  HEADLESS_BODY_HAND_POSE;

/**
 * Neck-open body leg stance (2026-10-24, pt190u): match the clothed preview, whose
 * feet land about shoulder-width apart with a clear gap between the legs. Moderate on
 * purpose (the 2026-10-23 wide straddle came out too wide); body_composition does not
 * widen it.
 * @param {{ body_composition?: string }} [opts]
 * @returns {string}
 */
export function headlessLegStanceFragment(opts = {}) {
  void opts;
  return (
    'legs straight with the feet about shoulder-width apart, ' +
    'a clear gap between the left and right legs from the thighs down to the ankles, ' +
    'NOT feet together, NOT legs touching, NOT a wide straddle'
  );
}

/** Extra positive cues for models that ignore short bans (also mirrored in negative prompt). */
const HEADLESS_BODY_ANTI_FRAGMENT =
  'avoid: head, face, hair, crossed arms, folded arms, hugging pose, arms across chest, ' +
  'A-pose, arms at sides, outerwear, outfit, shirt, pants, dress, skirt, shoes, socks, fully nude, bare genitals';

/** Krea / diffusers negative_prompt for neck-open Body+Cloth bodies. */
export const HEADLESS_BODY_NEGATIVE_PROMPT =
  'head, face, skull, hair, ears, eyes, nose, mouth, lips, chin, jaw, neck up, portrait, bust, ' +
  'crossed arms, folded arms, arms across chest, hugging pose, hands on hips, A-pose, arms at sides, ' +
  'shirt, pants, jeans, dress, skirt, jacket, coat, hoodie, outerwear, outfit, shoes, boots, socks, hat, helmet, ' +
  'fully nude, naked genitals, bare breasts without tube bra, lingerie lace, lingerie set, bikini, ' +
  'fused fingers, webbed fingers, fingers stuck together, mitten hands, closed fist, ' +
  'missing fingernails, nail-less fingertips';

/**
 * Body+Cloth Krea subject: physique comes from the character concept; clothing is fan-out only.
 * Base mesh wears gender-specific skin-tight underwear only (not street clothes, not fully nude).
 * @param {string} characterConcept
 * @param {''|'male'|'female'} [gender]
 */
export function buildHeadlessBodySubjectPrompt(characterConcept, gender = '') {
  const g = normalizeCharacterGender(gender);
  const genderLead =
    g === 'male'
      ? 'adult male neck-open humanoid mannequin body'
      : g === 'female'
        ? 'adult female neck-open humanoid mannequin body'
        : 'neck-open humanoid mannequin body';
  const underwear = headlessBodyUnderwearFragment(g);
  const concept = String(characterConcept || '').trim();
  if (!concept) {
    return `${genderLead} for compositing, ${underwear}`;
  }
  return (
    `${genderLead} for compositing, physique and proportions inspired by: ${concept}, ` +
    `${underwear} — all outerwear and Appearance-slot garments are added separately`
  );
}

/** Single garment / accessory product shot for Appearance slots. */
const ISOLATED_GARMENT_FRAGMENT =
  'single isolated garment or accessory only, product shot on plain background, ' +
  'no person wearing it, no full human body, no head, no face';

/** Hair is its own head accessory. The product shot is the hairstyle, not a portrait. */
const HAIR_ISOLATED_FRAGMENT =
  'isolated hairstyle only, sized to sit on one humanoid head, ' +
  'hair volume with a clear opening where the head attaches, ' +
  'no face, no eyes, no body, no clothing, plain studio backdrop, NOT a full person';

/**
 * Clothing-only "ghost mannequin" product shot for Chest/Legs/Hands/Shoes/Waist/Body.
 * The clothing keeps the shape and T-pose of the run's body (base.vrm bone fit in
 * appearance_component) but NO body is drawn: image→3D must rebuild only the
 * clothing piece, never skin, head, hands or feet (2026-10-23: the old
 * "worn on a mannequin" wording made Krea draw whole bodies, which became
 * whole-body slot pieces).
 */
const WORN_TPOSE_GARMENT_FRAGMENT =
  'clothing-only ghost mannequin product shot, the clothing piece alone with an invisible body, ' +
  'hollow clothing shaped as if worn by an invisible humanoid body standing in a T-pose, ' +
  'empty openings at the neck, cuffs and hems with nothing inside, ' +
  'NO visible body, NO skin, NO mannequin, NO person, NO head, NO face, NO neck, NO hands, NO feet, ' +
  'clothing correctly sized for the body, neutral background';

/** Per-slot clothing-only cues (T-pose fit per docs Pages/appearance.md). */
const CLOTHING_ONLY_SLOT_FRAGMENTS = Object.freeze({
  Chest:
    'top or jacket only, sleeves extended straight out horizontally to the sides as in a T-pose, ' +
    'sleeve ends open and empty, no pants, no shoes',
  Body:
    'full-body clothing only from the neck to the wrists and ankles, sleeves extended horizontally as in a T-pose, ' +
    'legs of the clothing straight and only slightly apart, open empty neck, cuffs and ankle hems, ' +
    'NO shoes, NO boots, NO footwear, NO gloves',
  Legs:
    'legwear only from the waist to the ankles, legs of the clothing straight and only slightly apart, ' +
    'open empty waist and ankle hems, NO shoes, NO boots, NO footwear, NO top',
  Waist:
    'waist piece only (belt, sash or hip piece), shaped around an invisible waist, no pants, no top',
  Shoes:
    'a pair of footwear only, empty, side by side about hip-width apart as if worn by invisible feet, ' +
    'toes pointing toward the camera, NO legs, NO feet, NO socks, NO skin',
  Hands:
    'a pair of empty gloves only, shaped as if worn on invisible hands of a T-pose body, ' +
    `${RELAXED_OPEN_HAND_POSE}, ` +
    'open empty wrist cuffs, NO hands, NO skin',
});

/**
 * Words that name a garment class for one bone slot. A word that belongs to
 * another slot is named in the Mage prompt so that piece is left out.
 */
const SLOT_GARMENT_WORDS = Object.freeze({
  Chest: ['coat', 'jacket', 'vest', 'shirt', 'hoodie', 'cloak', 'cape', 'blazer', 'cardigan', 'overcoat', 'duster', 'tunic'],
  Body: ['bodysuit', 'jumpsuit', 'leotard', 'catsuit', 'unitard', 'onesie'],
  Legs: ['pants', 'trousers', 'shorts', 'leggings', 'shin', 'greave', 'greaves', 'knee', 'skirt', 'chaps', 'guard', 'guards'],
  Waist: ['belt', 'sash', 'buckle', 'pouch', 'pouches', 'harness'],
  Shoes: ['shoe', 'shoes', 'sneaker', 'sneakers', 'boot', 'boots', 'footwear', 'high-top', 'hightop'],
  Hands: ['glove', 'gloves', 'gauntlet', 'gauntlets', 'mitt', 'mitts'],
  Head: ['visor', 'cap', 'hat', 'helmet', 'mask', 'crown', 'headwear', 'goggles', 'hood'],
  Hair: ['hair', 'locs', 'locks', 'braids', 'ponytail', 'bun', 'dread', 'dreads'],
  Neck: ['necklace', 'choker', 'pendant', 'chain', 'scarf'],
});

/** Standalone words that name leftover clothing, not a color or a material. */
const LABEL_JUNK_WORDS = new Set(['wear', 'outfit', 'clothing', 'apparel', 'costume']);

/**
 * Bone-sized pose for the garment that stays. The wording is the same for
 * every avatar. The clothing name supplies the colors. 2026-10-25: naming
 * this outfit's coat, visor, and belt inside the cue kept the neighboring pieces.
 */
const PREVIEW_SPLIT_SLOT_CUE = Object.freeze({
  Chest:
    'Keep only the coat or jacket: its collar, the open front, and both sleeves stretched straight out to the wrists. The inside of the coat is empty.',
  Body:
    'Keep the one-piece body garment only, in a T-pose. The arms stay straight out to the wrists. ' +
    'The legs stay straight and shoulder-width apart, down to the ankles. The neck, wrist, and ankle openings stay empty. ' +
    'It stays as tall as the body from the neck to the ankles.',
  Legs:
    'Keep the leg garment only. Both legs stay straight and shoulder-width apart, from the hips to just above the ankles. ' +
    'Nothing is on the feet. Nothing is above the hips. It stays as long as the leg bones.',
  LegsPlates:
    'Keep only the two lower-leg plates, one on each shin. Each plate runs from just below the knee to just above the ankle and stays that size. ' +
    'The legs stay straight and shoulder-width apart. Nothing covers the thighs, the hips, or the feet.',
  Waist:
    'Keep the hip band only. It stays a horizontal band around the hips, only as tall as a belt and no wider than the hips. ' +
    'Nothing hangs onto the legs or the chest.',
  Shoes:
    'Keep the pair of shoes only. They stay side by side, hip-width apart, toes pointing forward, empty inside. ' +
    'Each shoe stays as long as a foot. A high collar stops at the lower shin. No leg continues above that.',
  Hands:
    'Keep the pair of gloves only, in a T-pose. They stay apart. Each hand stays relaxed and open. ' +
    'Each finger stays separately visible, with a clear gap so no two fingers touch or overlap. ' +
    'The fingers stay gently curved. The thumb stays out away from the index finger. ' +
    'Each glove is only a hand plus a short forearm cuff. No sleeve continues above the cuff.',
  Head:
    'Keep the head accessory only. It stays no bigger than the skull and sits where the head was. ' +
    'No face, no hair, no neck, and no shoulders remain.',
  Hair:
    'Keep the hair only. It stays the same size and shape it already has on the skull. No face, no hat, and no body remain.',
  Neck:
    'Keep the neck band only. It stays one thin ring, only as tall as the neck bone, empty in the middle. ' +
    'It does not cover the head or the chest.',
});

function tokenOwnsSlot(token, slot) {
  const words = SLOT_GARMENT_WORDS[slot] || [];
  return words.some((word) => token === word || token.includes(word));
}

/** Words in this piece's own name that belong to a different slot, or that just mean "clothing". */
export function clothingLabelOmitWords(label, slot) {
  const slotName = String(slot || '').trim();
  const tokens = String(label || '').split(/[^a-z0-9+-]+/i).filter(Boolean);
  const omit = [];
  tokens.forEach((token) => {
    const low = token.toLowerCase();
    if (LABEL_JUNK_WORDS.has(low)) {
      omit.push(low);
      return;
    }
    if (tokenOwnsSlot(low, slotName)) return;
    const foreign = Object.keys(SLOT_GARMENT_WORDS).some(
      (other) => other !== slotName && tokenOwnsSlot(low, other),
    );
    if (foreign) omit.push(low);
  });
  return [...new Set(omit)];
}

function garmentWordsInLabel(label) {
  const tokens = String(label || '')
    .toLowerCase()
    .split(/[^a-z0-9+-]+/i)
    .filter(Boolean);
  const allWords = Object.values(SLOT_GARMENT_WORDS).flat();
  const found = [];
  tokens.forEach((token) => {
    const match = allWords
      .filter((word) => token === word || token.includes(word))
      .sort((a, b) => b.length - a.length)[0];
    if (match && !found.includes(match)) found.push(match);
  });
  return found;
}

/** Short garment classes named by the other pieces, in the order the user wrote them. */
export function siblingGarmentClasses(siblings) {
  const classes = [];
  (Array.isArray(siblings) ? siblings : []).forEach((label) => {
    const words = garmentWordsInLabel(label);
    const phrase = words.join(' ').trim();
    if (phrase && !classes.includes(phrase)) classes.push(phrase);
  });
  return classes;
}

function keptMaterialPhrase(label, slot) {
  const omit = new Set(clothingLabelOmitWords(label, slot));
  const kept = String(label || '')
    .trim()
    .split(/\s+/)
    .filter((word) => {
      const low = word.toLowerCase().replace(/[^a-z0-9+-]/gi, '');
      return low && !omit.has(low);
    });
  return kept.join(' ').trim() || 'this garment';
}

const PREVIEW_SPLIT_SLOT_BONES = Object.freeze({
  Chest: 'the chest, spine, shoulder, and upper-arm bones only',
  Body: 'the hips, spine, shoulder, and upper-arm bones only',
  Legs: 'the hip, upper-leg, lower-leg, and foot bones only',
  LegsPlates: 'the lower-leg bones only',
  Waist: 'the hip bones and the top of the thigh bones only',
  Shoes: 'the foot and toe bones only',
  Hands: 'the hand and forearm bones only',
  Head: 'the head bone only',
  Hair: 'the head bone only',
  Neck: 'the neck bone only',
});

function previewSplitCueKey(label, slot) {
  const slotName = String(slot || '').trim();
  if (slotName === 'Legs' && /\b(shin|greave|greaves|knee)\b/i.test(String(label || ''))) {
    return 'LegsPlates';
  }
  return slotName;
}

/**
 * Mage Edit instruction that lifts one garment off the Krea fully clothed preview.
 * The pose and the size match that slot's bones. Other pieces are omitted by the
 * names the user gave them.
 * @param {string} label
 * @param {string} slot
 * @param {string} [extra] typed Mage Edit note
 * @param {string[]} [siblings] the other clothing names in this outfit
 * @param {{ slotView?: boolean }} [options] true when the picture is already the bone-slot cut
 */
export function clothedPreviewGarmentIsolationPrompt(label, slot, extra = '', siblings = [], options = {}) {
  const piece = String(label || '').trim() || 'this garment';
  const slotName = String(slot || '').trim();
  const cueKey = previewSplitCueKey(piece, slotName);
  const cue = PREVIEW_SPLIT_SLOT_CUE[cueKey];
  const material = keptMaterialPhrase(piece, slotName);
  const omitWords = clothingLabelOmitWords(piece, slotName);
  const otherLabels = (Array.isArray(siblings) ? siblings : [])
    .map((name) => String(name || '').trim())
    .filter((name) => name && name.toLowerCase() !== piece.toLowerCase());
  const otherClasses = siblingGarmentClasses(otherLabels);
  const eraseList = otherClasses.length ? `the ${otherClasses.join(', the ')}, and the person` : 'the person';
  const pantsNote = omitWords.includes('wear') ? ' Erase the pants. The pants are not this piece.' : '';
  const bones = PREVIEW_SPLIT_SLOT_BONES[cueKey];
  if (options?.slotView) {
    const parts = [
      `This picture is already the ${slotName || 'clothing'} piece, cut from the clothed preview, in its pose and at its real size.`,
      'Keep those pixels.',
      `Keep the colors, materials, prints, and seams from "${material}".`,
      'Erase a leftover edge of any other garment. Do not draw clothing that is not already in this cut.',
    ];
    if (slotName === 'Waist') {
      parts.push('The body showing through the belt is not part of the belt. Erase it and continue the belt across that gap.');
    }
    if (cueKey === 'LegsPlates') {
      parts.push('Erase any fabric along the top edge that is not the plate.');
    }
    parts.push('Do not draw a person. Leave the plain white background.');
    if (bones) parts.push(`This piece is weighted to ${bones}.`);
    const note = String(extra || '').trim();
    if (note) parts.push(note);
    return parts.join(' ');
  }
  const parts = [
    `Edit this photo so it shows only one clothing piece: ${material} (${slotName || 'clothing'}).`,
    'Keep that piece visible, with its exact colors, materials, prints, seams, and details.',
    'Erase every garment that is not this piece.',
    'The picture must not contain any other clothing part.',
    'Leave a plain white background.',
    'Do not draw a person, a mannequin, or an empty white frame with no garment.',
  ];
  if (cue) parts.push(cue);
  parts.push(`Erase ${eraseList}.${pantsNote}`);
  if (bones) parts.push(`This piece is weighted to ${bones}.`);
  const note = String(extra || '').trim();
  if (note) parts.push(note);
  return parts.join(' ');
}

/** Krea negative_prompt for clothing-only pieces (worn + isolated product shots). */
export const CLOTHING_ONLY_NEGATIVE_PROMPT =
  'person, human, model, body, mannequin, dress form, torso, skin, bare skin, nude, naked, ' +
  'head, face, hair, neck, arms, legs, bare hands, fingers, bare feet, toes, portrait, full body shot';

/** Per-slot additions to the clothing-only negative prompt. */
const CLOTHING_ONLY_NEGATIVE_EXTRA = Object.freeze({
  Legs: 'shoes, boots, sneakers, footwear, socks, shirt, jacket',
  Body: 'shoes, boots, sneakers, footwear, gloves',
  Chest: 'pants, trousers, shoes',
  Waist: 'pants, trousers, shirt, shoes',
});

/** Hands and Hair keep their own part wording out of the negative. */
function clothingOnlyNegativePrompt(slot) {
  let neg = CLOTHING_ONLY_NEGATIVE_PROMPT;
  if (slot === 'Hands') neg = neg.replace(', fingers', '');
  if (slot === 'Hair') neg = neg.replace(', hair', '');
  const extra = CLOTHING_ONLY_NEGATIVE_EXTRA[slot];
  return extra ? `${neg}, ${extra}` : neg;
}

/** Extra worn-mannequin cues when Hands need finger topology for TRELLIS. */
export const TPOSE_HAND_ORIENTATION_FRAGMENT = RELAXED_OPEN_HAND_POSE;

const WORN_HANDS_FINGER_FRAGMENT =
  `${TPOSE_HAND_ORIENTATION_FRAGMENT}, ` +
  'hands with fingers clearly separated, visible gaps between thumb index and middle fingers, ' +
  'distinct individual fingers not a fused blob; for mittens a separate thumb pouch with fused finger shell is OK';

/** Body compositions kept for callers/tests; they no longer widen any stance (2026-10-23). */
export const WIDE_LEG_STANCE_BODY_COMPOSITIONS = Object.freeze(
  new Set(['fat', 'chubby', 'plus_size', 'stocky', 'curvy', 'muscular']),
);

const GENDER_FRAGMENTS = Object.freeze({
  male: 'male presentation, masculine proportions',
  female: 'female presentation, feminine proportions',
});

/** Strong mannequin gender cues for neck-open Body+Cloth (no face — silhouette must carry gender). */
const HEADLESS_MANNEQUIN_GENDER_FRAGMENTS = Object.freeze({
  male:
    'adult male mannequin body, masculine proportions, broad shoulders, narrow hips, flat chest, ' +
    'male torso silhouette, NOT female, NOT feminine, NOT breasts, NOT woman',
  female:
    'adult female mannequin body, feminine proportions, female torso silhouette, ' +
    'NOT male, NOT masculine, NOT man',
});

/** Clothing-only: gender sets the cut, never a drawn body. */
const CLOTHING_GENDER_FIT_FRAGMENTS = Object.freeze({
  male: 'menswear cut for an adult male body',
  female: 'womenswear cut for an adult female body',
});

/**
 * Body composition as clothing sizing ("sized for a muscular body"), so the piece
 * still fits the run's body without drawing it.
 * @param {{ body_composition?: string }} opts
 */
function clothingBodyFitFragment(opts = {}) {
  const c = normalizeBodyComposition(opts.body_composition);
  if (!c || c === 'average') return '';
  return `clothing sized and cut to fit a ${c.replace(/_/g, '-')} body`;
}

const MANNEQUIN_GENDER_FRAGMENTS = Object.freeze({
  male: 'male mannequin proportions',
  female: 'female mannequin proportions',
});

const ETHNICITY_FRAGMENTS = Object.freeze({
  asian: 'East Asian or Southeast Asian facial features',
  black: 'African facial features',
  white: 'European facial features',
  middle_eastern: 'Middle Eastern facial features',
});

/** Neck-open body has no face. Ethnicity has to land on the skin. */
const ETHNICITY_BODY_SKIN_FRAGMENTS = Object.freeze({
  asian: 'light to medium warm beige human skin on the chest, stomach, arms, hands, and legs',
  black:
    'dark brown African human skin on the chest, stomach, arms, hands, and legs, deep brown complexion, not pale, not grey, not light tan plastic',
  white: 'light European human skin on the chest, stomach, arms, hands, and legs',
  middle_eastern:
    'olive to medium tan Middle Eastern human skin on the chest, stomach, arms, hands, and legs',
});

/**
 * Body skin follows the complexion swatch when one was sampled.
 * @param {unknown} phrase
 * @param {unknown} hex
 * @returns {string}
 */
export function bodyComplexionFromSwatch(phrase, hex) {
  const tone = String(phrase || '').trim();
  const color = String(hex || '').trim();
  if (!tone && !color) return '';
  const swatch = [tone, color && !tone.toLowerCase().includes(color.toLowerCase()) ? color : '']
    .filter(Boolean)
    .join(', ');
  return (
    `body skin matches the complexion swatch exactly: ${swatch}, ` +
    'the same complexion on the chest, stomach, arms, hands, and legs'
  );
}

/**
 * Clothed preview head. The face is the ICT head from the rig, not a new portrait.
 * Skin follows the complexion swatch. Ethnicity is only the fallback when no swatch exists.
 * @param {unknown} ethnicity
 * @param {{ skin_tone_phrase?: string, skin_tone_hex?: string }} [swatch]
 * @returns {string}
 */
export function garbedPreviewIctHeadFragment(ethnicity, swatch = {}) {
  const id = normalizeCharacterEthnicity(ethnicity);
  const skin =
    bodyComplexionFromSwatch(swatch.skin_tone_phrase, swatch.skin_tone_hex) ||
    ETHNICITY_BODY_SKIN_FRAGMENTS[id] ||
    '';
  return [
    'the head and face are the ICT humanoid template head from the face rig',
    'simple rigged template face, not a unique photoreal portrait',
    skin,
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * Fully clothed preview prompt. Face is the ICT head. Hands stay spread with nails.
 * Ethnicity colors the skin and does not add a photoreal facial-features line.
 * @param {string} subject
 * @param {object} [opts]
 * @returns {{ prompt: string, promptOptions: object }}
 */
export function composeGarbedBodyPreviewPrompt(subject, opts = {}) {
  const promptOptions = normalizeTextToImagePromptOptions({
    ...STUDIO_GARBED_BODY_TEXT_TO_IMAGE_OPTIONS,
    character_gender: opts.character_gender || '',
    body_composition: opts.body_composition || '',
    stature_cm: opts.stature_cm,
    skin_tone_phrase: opts.skin_tone_phrase || '',
    skin_tone_hex: opts.skin_tone_hex || '',
  });
  const base = buildTextToImagePrompt(String(subject || '').trim(), promptOptions);
  const prompt = [
    base,
    garbedPreviewIctHeadFragment(opts.character_ethnicity, opts),
    HEADLESS_HAND_DETAIL,
  ]
    .filter(Boolean)
    .join(', ');
  return { prompt, promptOptions };
}

const BODY_COMPOSITION_FRAGMENTS = Object.freeze({
  skinny: 'skinny body composition, very thin frame, low body fat, narrow waist and limbs',
  slim: 'slim body composition, lean slender build',
  athletic: 'athletic body composition, toned muscle, fit sporty physique',
  muscular: 'muscular body composition, heavily muscled defined physique',
  curvy: 'curvy body composition, soft hourglass silhouette, fuller hips and chest',
  chubby: 'chubby body composition, soft rounded midsection and limbs',
  fat: 'fat body composition, high body fat, heavyset silhouette',
  plus_size: 'plus-size body composition, full figure, generous proportions',
  stocky: 'stocky body composition, thick solid compact build',
  lanky: 'lanky body composition, long thin limbs, narrow torso',
  petite: 'petite body composition, small delicate frame',
  average: 'average body composition, balanced everyday adult proportions',
  skeletal: 'skeletal body composition, emaciated gaunt figure, bones visible under skin',
  zombie:
    'zombie undead body composition, decaying gaunt flesh, hollow sunken features, thin rotting limbs',
});

/**
 * @param {unknown} value
 * @returns {''|'male'|'female'}
 */
export function normalizeCharacterGender(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (raw === 'male' || raw === 'man' || raw === 'm') return 'male';
  if (raw === 'female' || raw === 'woman' || raw === 'f') return 'female';
  return '';
}

/**
 * @param {unknown} value
 * @returns {''|'asian'|'black'|'white'|'middle_eastern'}
 */
export function normalizeCharacterEthnicity(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (raw === 'asian' || raw === 'east_asian') return 'asian';
  if (raw === 'black' || raw === 'african') return 'black';
  if (raw === 'white' || raw === 'caucasian') return 'white';
  if (raw === 'middle_eastern' || raw === 'mideast' || raw === 'middleeast') {
    return 'middle_eastern';
  }
  return '';
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeBodyComposition(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!raw) return '';
  const aliases = {
    thin: 'skinny',
    skinny: 'skinny',
    slim: 'slim',
    slender: 'slim',
    lean: 'slim',
    athletic: 'athletic',
    fit: 'athletic',
    sporty: 'athletic',
    muscular: 'muscular',
    muscle: 'muscular',
    bodybuilder: 'muscular',
    buff: 'muscular',
    curvy: 'curvy',
    hourglass: 'curvy',
    chubby: 'chubby',
    soft: 'chubby',
    fat: 'fat',
    obese: 'fat',
    heavyset: 'fat',
    plus_size: 'plus_size',
    plussize: 'plus_size',
    stocky: 'stocky',
    thick: 'stocky',
    lanky: 'lanky',
    gangly: 'lanky',
    petite: 'petite',
    average: 'average',
    medium: 'average',
    normal: 'average',
    skeletal: 'skeletal',
    emaciated: 'skeletal',
    gaunt: 'skeletal',
    zombie: 'zombie',
    undead: 'zombie',
    rotting: 'zombie',
  };
  const id = aliases[raw] || raw;
  return BODY_COMPOSITION_IDS.has(id) ? id : '';
}

/**
 * Extra stance cues for Legs / Shoes / Body so left and right limbs never touch
 * (merged knees/ankles break skin-weight segmentation).
 * Shoes keep footwear language; Legs/Body insist on bare feet so pants do not grow boots.
 * @param {{ body_composition?: string, appearance_slot?: string }} [opts]
 * @returns {string}
 */
export function wornLegStanceFragment(opts = {}) {
  // 2026-10-23 clothing-only: no wide stance (legs came out too wide and did not fit
  // the body); the clothing keeps the body's own stance. body_composition is ignored.
  const slot = String(opts.appearance_slot || '').trim();
  if (slot === 'Shoes') {
      return (
      'footwear side by side about hip-width apart, left and right footwear must not touch, ' +
      'NOT merged into one block'
      );
    }
    return (
    'legs of the clothing straight and only slightly apart, ' +
    'NO shoes, NO boots, NO sneakers, NO footwear attached to the clothing'
  );
}

/**
 * @param {unknown} value
 * @param {{ min?: number, max?: number }} [range]
 * @returns {number|null}
 */
export function normalizeBodyMetricNumber(value, range = {}) {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  const min = range.min ?? 0;
  const max = range.max ?? Number.POSITIVE_INFINITY;
  if (n < min || n > max) return null;
  return Math.round(n * 10) / 10;
}

/** @param {number} cm */
export function cmToFeetInches(cm) {
  let totalIn = Math.round(cm / 2.54);
  let feet = Math.floor(totalIn / 12);
  let inches = totalIn - feet * 12;
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

/**
 * Inches box text. A converted 0 is left blank so a click does not insert 0
 * before the number the user types.
 * @param {number|string|null|undefined} inches
 * @returns {string}
 */
export function heightInchesFieldText(inches) {
  if (inches == null || inches === '') return '';
  const text = String(inches).trim();
  if (!text || Number(text) === 0) return '';
  return text;
}

/** @param {number} feet @param {number} inches */
export function feetInchesToCm(feet, inches) {
  return Math.round((Number(feet) * 12 + Number(inches)) * 2.54 * 10) / 10;
}

/** @param {number} kg */
export function kgToLb(kg) {
  return Math.round(kg * 2.20462 * 10) / 10;
}

/** @param {number} lb */
export function lbToKg(lb) {
  return Math.round((lb / 2.20462) * 10) / 10;
}

/**
 * Parse a weight field draft into kg only when the value is in the accepted range.
 * Incomplete drafts (e.g. typing "1" while aiming for 180 lb) return committed:false
 * so the UI can keep the draft without wiping via normalizeBodyMetricNumber(min:20).
 *
 * @param {string} raw
 * @param {'kg'|'lb'} unit
 * @returns {{ kg: number|null, committed: boolean }}
 */
export function commitBodyWeightInput(raw, unit = 'kg') {
  const text = String(raw ?? '').trim();
  if (!text) return { kg: null, committed: true };
  const n = Number(text);
  if (!Number.isFinite(n)) return { kg: null, committed: false };
  const kg = unit === 'lb' ? lbToKg(n) : n;
  if (kg < 20 || kg > 400) return { kg: null, committed: false };
  return { kg, committed: true };
}

/**
 * Parse height draft into cm when in range (80–280).
 * @param {{ cm?: string, feet?: string, inches?: string }} draft
 * @param {'cm'|'ft'} unit
 * @returns {{ cm: number|null, committed: boolean }}
 */
export function commitBodyHeightInput(draft, unit = 'cm') {
  if (unit === 'cm') {
    const text = String(draft?.cm ?? '').trim();
    if (!text) return { cm: null, committed: true };
    const n = Number(text);
    if (!Number.isFinite(n)) return { cm: null, committed: false };
    if (n < 80 || n > 280) return { cm: null, committed: false };
    return { cm: Math.round(n * 10) / 10, committed: true };
  }
  const feetText = String(draft?.feet ?? '').trim();
  const inchesText = String(draft?.inches ?? '').trim();
  if (!feetText && !inchesText) return { cm: null, committed: true };
  const feet = feetText === '' ? 0 : Number(feetText);
  const inches = inchesText === '' ? 0 : Number(inchesText);
  if (!Number.isFinite(feet) || !Number.isFinite(inches)) {
    return { cm: null, committed: false };
  }
  // Wait until feet is entered before committing (inches-only is incomplete).
  if (feetText === '') return { cm: null, committed: false };
  const cm = feetInchesToCm(feet, inches);
  if (cm < 80 || cm > 280) return { cm: null, committed: false };
  return { cm, committed: true };
}

/**
 * Prompt fragments for height / weight / composition (humanoid body path).
 * @param {object} opts - already normalized
 * @returns {string[]}
 */
export function buildBodyPhysiquePromptParts(opts) {
  const parts = [];
  const composition = opts.body_composition;
  if (composition && BODY_COMPOSITION_FRAGMENTS[composition]) {
    parts.push(BODY_COMPOSITION_FRAGMENTS[composition]);
  }
  if (typeof opts.body_height_cm === 'number') {
    const { feet, inches } = cmToFeetInches(opts.body_height_cm);
    parts.push(
      `approximately ${Math.round(opts.body_height_cm)} cm tall (${feet}'${inches}")`,
    );
  }
  if (typeof opts.body_weight_kg === 'number') {
    parts.push(
      `approximately ${Math.round(opts.body_weight_kg)} kg body weight (${kgToLb(opts.body_weight_kg)} lb)`,
    );
  }
  return parts;
}

/**
 * Ensures pose presets do not conflict (T/A-pose vs creature rig helpers).
 * @param {object|null|undefined} options
 * @returns {object}
 */
export function normalizeTextToImagePromptOptions(options) {
  const opts = { ...DEFAULT_TEXT_TO_IMAGE_PROMPT_OPTIONS, ...(options || {}) };
  opts.creature_rig_ready = Boolean(opts.creature_rig_ready);
  opts.head_forward = Boolean(opts.head_forward);
  opts.tail_clear = Boolean(opts.tail_clear);
  opts.standing_pose = Boolean(opts.standing_pose);
  opts.mouth_open = Boolean(opts.mouth_open);
  opts.headless_body = Boolean(opts.headless_body);
  opts.isolated_garment = Boolean(opts.isolated_garment);
  opts.worn_tpose_garment = Boolean(opts.worn_tpose_garment);
  opts.character_gender = normalizeCharacterGender(opts.character_gender);
  opts.character_ethnicity = normalizeCharacterEthnicity(opts.character_ethnicity);
  opts.body_composition = normalizeBodyComposition(opts.body_composition);
  opts.body_height_cm = normalizeBodyMetricNumber(opts.body_height_cm, {
    min: 80,
    max: 280,
  });
  opts.body_weight_kg = normalizeBodyMetricNumber(opts.body_weight_kg, {
    min: 20,
    max: 400,
  });
  opts.head_track = normalizeHeadTrack(opts.head_track);
  opts.likeness_source = normalizeLikenessSource(opts.likeness_source);
  opts.skin_tone_phrase = String(opts.skin_tone_phrase || '').trim();
  const hexRaw = String(opts.skin_tone_hex || '').trim().toLowerCase();
  opts.skin_tone_hex = /^#[0-9a-f]{6}$/.test(hexRaw) ? hexRaw : '';

  if (opts.worn_tpose_garment) {
    opts.isolated_garment = false;
    opts.headless_body = false;
    opts.creature_rig_ready = false;
    opts.full_body = true;
    opts.t_pose = true;
    opts.a_pose = false;
    opts.head_forward = false;
    opts.tail_clear = false;
    opts.standing_pose = false;
    if (!opts.camera_view) {
      opts.camera_view = 'front';
    }
  } else if (opts.isolated_garment) {
    opts.headless_body = false;
    opts.creature_rig_ready = false;
    opts.full_body = false;
    opts.t_pose = false;
    opts.a_pose = false;
    opts.head_forward = false;
    opts.tail_clear = false;
    opts.standing_pose = false;
  } else if (opts.headless_body) {
    opts.isolated_garment = false;
    opts.creature_rig_ready = false;
    opts.full_body = true;
    opts.t_pose = true;
    opts.a_pose = false;
    opts.head_forward = false;
    opts.tail_clear = false;
    opts.standing_pose = false;
    if (!opts.camera_view) {
      opts.camera_view = 'front';
    }
  } else if (opts.creature_rig_ready) {
    // Humanoid arm poses fight quadruped silhouette — force off.
    opts.t_pose = false;
    opts.a_pose = false;
    opts.head_forward = true;
    opts.tail_clear = true;
    opts.standing_pose = true;
    opts.full_body = true;
    // Creature path: gender / ethnicity / physique / humanoid head track are N/A.
    opts.character_gender = '';
    opts.character_ethnicity = '';
    opts.body_composition = '';
    opts.body_height_cm = null;
    opts.body_weight_kg = null;
    opts.head_track = HEAD_TRACK.MESHMONK;
    if (!opts.camera_view) {
      opts.camera_view = 'side_left';
    }
  } else if (opts.t_pose && opts.a_pose) {
    opts.a_pose = false;
  }

  opts.all_orthographic_views = Boolean(opts.all_orthographic_views);
  if (opts.all_orthographic_views && !opts.camera_view) {
    opts.camera_view = 'front';
  }
  return opts;
}

/**
 * @param {string} basePrompt
 * @param {object|null|undefined} options
 * @param {{ forMultiviewSet?: boolean }} [extra]
 * @returns {string}
 */
export function buildTextToImagePrompt(basePrompt, options, extra = {}) {
  const opts = normalizeTextToImagePromptOptions(options);
  const subject = opts.headless_body
    ? buildHeadlessBodySubjectPrompt(basePrompt, opts.character_gender)
    : String(basePrompt || '').trim();
  if (!subject) return '';

  const parts = [subject];

  if (opts.character_gender && GENDER_FRAGMENTS[opts.character_gender]) {
    if (opts.headless_body) {
      parts.push(HEADLESS_MANNEQUIN_GENDER_FRAGMENTS[opts.character_gender]);
    } else if (opts.worn_tpose_garment) {
      parts.push(CLOTHING_GENDER_FIT_FRAGMENTS[opts.character_gender]);
    } else if (!opts.isolated_garment) {
      parts.push(GENDER_FRAGMENTS[opts.character_gender]);
    }
  }
  if (
    opts.character_ethnicity &&
    ETHNICITY_FRAGMENTS[opts.character_ethnicity] &&
    !opts.headless_body &&
    !opts.isolated_garment &&
    !opts.worn_tpose_garment
  ) {
    parts.push(ETHNICITY_FRAGMENTS[opts.character_ethnicity]);
  }
  if (
    opts.skin_tone_phrase &&
    !opts.isolated_garment &&
    !opts.worn_tpose_garment
  ) {
    parts.push(opts.skin_tone_phrase);
  }
  // Physique (composition / height / weight) — body + neck-open + worn mannequin; not isolated garments.
  if (!opts.isolated_garment && !opts.creature_rig_ready && !opts.worn_tpose_garment) {
    parts.push(...buildBodyPhysiquePromptParts(opts));
  }

  if (opts.worn_tpose_garment) {
    // Clothing-only: the body's physique only sizes the clothing (no body drawn).
    const fit = clothingBodyFitFragment(opts);
    if (fit) parts.push(fit);
    parts.push(WORN_TPOSE_GARMENT_FRAGMENT);
    const slotFrag = CLOTHING_ONLY_SLOT_FRAGMENTS[String(opts.appearance_slot || '')];
    if (slotFrag) parts.push(slotFrag);
  } else if (opts.headless_body) {
    parts.push(HEADLESS_BODY_FRAGMENT);
    parts.push(headlessBodyUnderwearFragment(opts.character_gender));
    parts.push(HEADLESS_BODY_ANTI_FRAGMENT);
    // Relaxed open hand: each finger stays visible. An edge-on hand stacks the digits.
    const swatchSkin = bodyComplexionFromSwatch(opts.skin_tone_phrase, opts.skin_tone_hex);
    if (swatchSkin) {
      parts.push(swatchSkin);
    } else {
      const bodySkin = ETHNICITY_BODY_SKIN_FRAGMENTS[opts.character_ethnicity];
      if (bodySkin) parts.push(bodySkin);
    }
    parts.push(HEADLESS_BODY_HAND_POSE);
    parts.push(headlessLegStanceFragment(opts));
  } else if (opts.isolated_garment) {
    parts.push(
      opts.appearance_slot === 'Hair' ? HAIR_ISOLATED_FRAGMENT : ISOLATED_GARMENT_FRAGMENT,
    );
  } else if (opts.full_body) {
    parts.push('full body shot, head to toe visible');
  }
  if (opts.creature_rig_ready) {
    parts.push(CREATURE_RIG_READY_FRAGMENT);
  } else if (opts.worn_tpose_garment) {
    // Fragment already includes T-pose wording; skip duplicate T_POSE_FRAGMENT.
  } else if (opts.t_pose) {
    parts.push(T_POSE_FRAGMENT);
  } else if (opts.a_pose) {
    parts.push(A_POSE_FRAGMENT);
  }
  if (opts.standing_pose) {
    parts.push(STANDING_POSE_FRAGMENT);
  }
  if (opts.head_forward) {
    parts.push(HEAD_FORWARD_FRAGMENT);
  }
  if (opts.tail_clear) {
    parts.push(TAIL_CLEAR_FRAGMENT);
  }
  // Face cue — skip neck-open / garment / mannequin paths (no usable face).
  if (
    opts.mouth_open &&
    !opts.headless_body &&
    !opts.isolated_garment &&
    !opts.worn_tpose_garment
  ) {
    parts.push(MOUTH_OPEN_FRAGMENT);
  }
  if (opts.remove_background) {
    parts.push('plain white background, isolated subject, no scenery');
  }
  if (extra.forMultiviewSet || opts.all_orthographic_views) {
    parts.push(MULTIVIEW_CONSISTENCY_FRAGMENT);
  }
  const viewFrag = VIEW_PROMPT_FRAGMENTS[opts.camera_view];
  if (viewFrag) {
    parts.push(viewFrag);
  }

  return parts.join(', ');
}

/**
 * Optional negative prompt for Krea when headless_body is set (passed via model_parameters).
 * @param {object|null|undefined} options
 * @returns {string}
 */
export function buildTextToImageNegativePrompt(options) {
  const opts = normalizeTextToImagePromptOptions(options);
  if (opts.headless_body) {
    return HEADLESS_BODY_NEGATIVE_PROMPT;
  }
  if (opts.worn_tpose_garment || opts.isolated_garment) {
    return clothingOnlyNegativePrompt(String(opts.appearance_slot || ''));
  }
  return '';
}

/**
 * Build one composed prompt per orthographic view (same subject + modifiers, different camera).
 * @param {string} basePrompt
 * @param {object|null|undefined} options
 * @returns {{ viewId: string, label: string, prompt: string }[]}
 */
export function buildOrthographicMultiviewPrompts(basePrompt, options) {
  const baseOpts = normalizeTextToImagePromptOptions(options);
  return STUDIO_ORTHOGRAPHIC_VIEW_IDS.map((viewId) => {
    const label =
      TEXT_TO_IMAGE_VIEW_OPTIONS.find((v) => v.id === viewId)?.label || viewId;
    return {
      viewId,
      label,
      prompt: buildTextToImagePrompt(
        basePrompt,
        { ...baseOpts, camera_view: viewId, all_orthographic_views: true },
        { forMultiviewSet: true },
      ),
    };
  });
}

/**
 * @param {string} basePrompt
 * @param {object|null|undefined} options
 * @returns {string|null}
 */
export function previewTextToImagePrompt(basePrompt, options) {
  const opts = normalizeTextToImagePromptOptions(options);
  if (opts.all_orthographic_views) {
    const views = buildOrthographicMultiviewPrompts(basePrompt, opts);
    if (!views.length || !views[0].prompt) return null;
    return `6 views (same seed): ${views.map((v) => v.viewId).join(', ')} — e.g. ${views[0].prompt}`;
  }
  const built = buildTextToImagePrompt(basePrompt, opts);
  const subject = String(basePrompt || '').trim();
  if (!subject || built === subject) return null;
  return built;
}

/**
 * Shared RNG seed for a multiview batch (identity lock across camera angles).
 * @returns {number}
 */
export function createMultiviewSeed() {
  return Math.floor(Math.random() * 2 ** 31);
}
