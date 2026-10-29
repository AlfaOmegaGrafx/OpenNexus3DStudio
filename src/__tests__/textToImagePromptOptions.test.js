import { describe, expect, it } from 'vitest';
import {
  buildOrthographicMultiviewPrompts,
  buildTextToImageNegativePrompt,
  buildTextToImagePrompt,
  buildHeadlessBodySubjectPrompt,
  composeGarbedBodyPreviewPrompt,
  normalizeTextToImagePromptOptions,
  previewTextToImagePrompt,
  commitBodyWeightInput,
  heightInchesFieldText,
  cmToFeetInches,
  STUDIO_CREATURE_MESH_READY_TEXT_TO_IMAGE_OPTIONS,
  STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
  STUDIO_GARMENT_TEXT_TO_IMAGE_OPTIONS,
  studioGarmentTextToImageOptionsForSlot,
  STUDIO_ORTHOGRAPHIC_VIEW_IDS,
  HEADLESS_BODY_NEGATIVE_PROMPT,
  clothedPreviewGarmentIsolationPrompt,
} from '../library/textToImagePromptOptions.js';

describe('textToImagePromptOptions', () => {
  it('appends modifier fragments to the subject prompt', () => {
    const prompt = buildTextToImagePrompt('a fox', {
      remove_background: true,
      full_body: true,
      camera_view: 'side_left',
    });
    expect(prompt).toContain('a fox');
    expect(prompt).toContain('plain white background');
    expect(prompt).toContain('full body');
    expect(prompt).toContain('left side profile');
  });

  it('mouth open chip appends jaw/lip fragment for face-visible shots', () => {
    const prompt = buildTextToImagePrompt('portrait of a knight', {
      mouth_open: true,
      remove_background: true,
    });
    expect(prompt).toContain('mouth open');
    expect(prompt).toContain('jaw slightly dropped');
    expect(prompt).toContain('not closed mouth');

    const headless = buildTextToImagePrompt(
      'streetwear body',
      STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
    );
    // Defaults omit mouth_open; even if forced, headless path must not add it.
    const forced = buildTextToImagePrompt('streetwear body', {
      ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
      mouth_open: true,
    });
    expect(headless).not.toContain('mouth open');
    expect(forced).not.toContain('mouth open');
  });

  it('allows only one pose preset at a time in the built prompt', () => {
    const tPose = buildTextToImagePrompt('knight', { t_pose: true, a_pose: true });
    expect(tPose).toContain('T-pose');
    expect(tPose).not.toContain('A-pose');

    const aOnly = buildTextToImagePrompt('knight', { a_pose: true });
    expect(aOnly).toContain('A-pose');
    expect(aOnly).not.toContain('T-pose');
  });

  it('normalizes conflicting pose flags', () => {
    const normalized = normalizeTextToImagePromptOptions({ t_pose: true, a_pose: true });
    expect(normalized.t_pose).toBe(true);
    expect(normalized.a_pose).toBe(false);
  });

  it('creature for rig disables T/A-pose and forces side + head/tail helpers', () => {
    const normalized = normalizeTextToImagePromptOptions({
      creature_rig_ready: true,
      t_pose: true,
      a_pose: true,
    });
    expect(normalized.creature_rig_ready).toBe(true);
    expect(normalized.t_pose).toBe(false);
    expect(normalized.a_pose).toBe(false);
    expect(normalized.head_forward).toBe(true);
    expect(normalized.tail_clear).toBe(true);
    expect(normalized.standing_pose).toBe(true);
    expect(normalized.full_body).toBe(true);
    expect(normalized.camera_view).toBe('side_left');

    const prompt = buildTextToImagePrompt('a fox', STUDIO_CREATURE_MESH_READY_TEXT_TO_IMAGE_OPTIONS);
    expect(prompt).toContain('quadruped rest pose');
    expect(prompt).toContain('head facing forward');
    expect(prompt).toContain('tail extended');
    expect(prompt).toContain('not tucked');
    expect(prompt).toContain('left side profile');
    expect(prompt).not.toContain('T-pose');
  });

  it('headless body prompt uses skin-tight underwear not street clothes or full nude', () => {
    const prompt = buildTextToImagePrompt(
      'brown tracksuit character',
      STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
    );
    expect(prompt).toContain('neck-open humanoid mannequin');
    expect(prompt).toContain('skin-tight briefs');
    expect(prompt).toContain('Appearance-slot');
    expect(prompt).toContain('neck-down');
    expect(prompt).toContain('open neck');
    expect(prompt).toContain('arms extended horizontally');
    // 2026-10-24 (pt190u): hand wording matches the clothed preview, no palms-down.
    expect(prompt).not.toContain('palms facing straight down');
    expect(prompt).not.toContain('NO clothing NO fabric');
    expect(prompt).not.toContain('head to toe visible');
  });

  it('headless body with male gender uses strong mannequin male cues', () => {
    const prompt = buildTextToImagePrompt('streetwear hero', {
      ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
      character_gender: 'male',
    });
    expect(prompt).toContain('adult male neck-open humanoid mannequin');
    expect(prompt).toContain('adult male mannequin body');
    expect(prompt).toContain('boxer briefs');
    expect(prompt).toContain('NOT female');
    expect(prompt).not.toContain('neutral grey or skin-toned mannequin');
    expect(prompt).not.toContain('female presentation');
  });

  it('headless body with female gender uses strong mannequin female cues', () => {
    const prompt = buildTextToImagePrompt('knight', {
      ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
      character_gender: 'female',
    });
    expect(prompt).toContain('adult female neck-open humanoid mannequin');
    expect(prompt).toContain('adult female mannequin body');
    expect(prompt).toContain('tube bra');
    expect(prompt).toContain("women's briefs");
    expect(prompt).toContain('NOT male');
  });

  it('buildHeadlessBodySubjectPrompt separates character concept from outerwear', () => {
    const wrapped = buildHeadlessBodySubjectPrompt('cyberpunk runner in a tracksuit', 'male');
    expect(wrapped).toContain('adult male neck-open');
    expect(wrapped).toContain('cyberpunk runner');
    expect(wrapped).toContain('boxer briefs');
    expect(wrapped).toContain('Appearance-slot');
  });

  it('headless body prompt forces neck-open / no-head phrases', () => {
    const prompt = buildTextToImagePrompt(
      'casual streetwear body',
      STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
    );
    expect(prompt).toContain('neck-down');
    expect(prompt).toMatch(/NO HEAD|no head/i);
    expect(prompt).toContain('no skull');
    expect(prompt).toContain('open neck');
    expect(prompt).toContain('blank');
    expect(prompt).toContain('T-pose');
    expect(prompt).toContain('NOT crossed arms');
    expect(prompt).toContain('avoid: head');
    expect(prompt).not.toContain('head to toe visible');
  });

  it('headless body uses the clothed preview hand and leg spread wording', () => {
    const prompt = buildTextToImagePrompt(
      'casual streetwear body',
      STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
    );
    const previewHands =
      'each finger separately visible, a clear gap between every finger so no two fingers touch or overlap, ' +
      'fingers gently curved in a natural rest, thumb held out away from the index finger';
    expect(prompt).toContain(previewHands);
    expect(composeGarbedBodyPreviewPrompt('casual streetwear body').prompt).toContain(previewHands);
    expect(prompt).not.toMatch(/palms down|palms facing straight down/i);
    expect(prompt).not.toContain('hands far from the torso, palms down');
    expect(prompt).toContain('fingernail on the thumb and on every finger');
    // Moderate stance like the clothed preview (not the old too-wide straddle).
    const stance =
      'legs straight with the feet about shoulder-width apart, ' +
      'a clear gap between the left and right legs from the thighs down to the ankles';
    expect(prompt).toContain(stance);
    expect(prompt).toContain('NOT feet together');
    expect(prompt).not.toContain('only slightly apart');
    expect(prompt).not.toMatch(/hip-width|air gap|legs must not touch/i);
    expect(prompt).not.toContain('shin guards and ankle pads stay separate');
    expect(prompt).not.toContain('1.25 to 1.5');
    const thick = buildTextToImagePrompt('casual streetwear body', {
      ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
      body_composition: 'fat',
    });
    expect(thick).toContain(stance);
    expect(thick).not.toMatch(/hip-width|air gap/i);
    expect(thick).not.toContain('1.5 to 2');
    const negative = buildTextToImageNegativePrompt(STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS);
    expect(negative).toContain('fused fingers');
    expect(negative).toContain('missing fingernails');
    expect(negative).not.toMatch(/knees touching|legs touching|merged legs|feet together|wide straddle/);
  });

  it('headless body negative prompt bans head and crossed arms for Krea', () => {
    const negative = buildTextToImageNegativePrompt(STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS);
    expect(negative).toBe(HEADLESS_BODY_NEGATIVE_PROMPT);
    expect(negative).toContain('head');
    expect(negative).toContain('crossed arms');
    expect(buildTextToImageNegativePrompt({ headless_body: false })).toBe('');
    // clothing pieces get the clothing-only negative
    expect(buildTextToImageNegativePrompt({ isolated_garment: true })).toContain('mannequin');
  });

  it('garment prompt is isolated clothing without full body', () => {
    const prompt = buildTextToImagePrompt(
      'red joggers',
      STUDIO_GARMENT_TEXT_TO_IMAGE_OPTIONS,
    );
    expect(prompt).toContain('isolated garment');
    expect(prompt).toContain('no full human body');
    expect(prompt).not.toContain('T-pose');
    expect(prompt).not.toContain('head to toe');
  });

  it('worn T-pose clothing options ask for clothing-only ghost mannequin shots', () => {
    const opts = studioGarmentTextToImageOptionsForSlot('Chest');
    expect(opts.worn_tpose_garment).toBe(true);
    expect(opts.t_pose).toBe(true);
    const prompt = buildTextToImagePrompt('quilted vest', opts);
    expect(prompt).toContain('clothing-only ghost mannequin');
    expect(prompt).toContain('invisible body');
    expect(prompt).toContain('T-pose');
    expect(prompt).toContain('sleeves extended straight out horizontally');
    expect(prompt).toMatch(/NO visible body, NO skin/);
    expect(prompt).not.toMatch(/worn on a featureless|wider than shoulder-width|straddle/);
    expect(prompt).not.toContain('isolated garment');
    const neg = buildTextToImageNegativePrompt(opts);
    expect(neg).toContain('mannequin');
    expect(neg).toContain('bare skin');
    expect(neg).toContain('head');
    expect(neg).toContain('bare feet');

    // physique only sizes the clothing; no body is drawn
    const muscular = buildTextToImagePrompt(
      'quilted vest',
      studioGarmentTextToImageOptionsForSlot('Chest', {
        body_composition: 'muscular',
        character_gender: 'male',
      }),
    );
    expect(muscular).toContain('clothing sized and cut to fit a muscular body');
    expect(muscular).toContain('menswear cut');
    expect(muscular).not.toMatch(/mannequin proportions|defined physique/);

    const legsOpts = studioGarmentTextToImageOptionsForSlot('Legs');
    const legsPrompt = buildTextToImagePrompt('tactical pants', legsOpts);
    expect(legsPrompt).toContain('legwear only');
    expect(legsPrompt).toContain('only slightly apart');
    expect(legsPrompt).toMatch(/NO shoes/);
    expect(legsPrompt).not.toMatch(/wide open stance|1\.25 to 1\.5|straddle|bare (mannequin )?feet planted/i);
    expect(buildTextToImageNegativePrompt(legsOpts)).toContain('boots');

    const bodyPrompt = buildTextToImagePrompt('jumpsuit', studioGarmentTextToImageOptionsForSlot('Body'));
    expect(bodyPrompt).toMatch(/NO shoes/);
    expect(bodyPrompt).toContain('full-body clothing only');

    const handsOpts = studioGarmentTextToImageOptionsForSlot('Hands');
    const handsPrompt = buildTextToImagePrompt('leather gloves', handsOpts);
    expect(handsPrompt).toContain('each finger separately visible');
    expect(handsPrompt).toContain('thumb held out away from the index finger');
    expect(handsPrompt).toMatch(/relaxed open hands/i);
    expect(handsPrompt).toMatch(/NOT an edge-on hand/i);
    expect(handsPrompt).not.toMatch(/open palm/i);
    const handsNeg = buildTextToImageNegativePrompt(handsOpts);
    expect(handsNeg).toContain('bare hands');
    expect(handsNeg).not.toMatch(/, fingers/);

    const mittenPrompt = buildTextToImagePrompt('knit mittens', handsOpts);
    expect(mittenPrompt).toMatch(/relaxed open hands/i);
    expect(mittenPrompt).toMatch(/each finger separately visible/i);

    const shoesOpts = studioGarmentTextToImageOptionsForSlot('Shoes');
    const shoesPrompt = buildTextToImagePrompt('armored boots', shoesOpts);
    expect(shoesPrompt).toContain('a pair of footwear only');
    expect(shoesPrompt).toMatch(/NO legs, NO feet/);
    expect(shoesPrompt.toLowerCase()).toMatch(/\b(boots?|shoes?|footwear)\b/);
    expect(shoesPrompt).not.toMatch(/1\.25 to 1\.5|straddle/);

    const headNeg = buildTextToImageNegativePrompt(studioGarmentTextToImageOptionsForSlot('Head'));
    expect(headNeg).toContain('face');
    const hairNeg = buildTextToImageNegativePrompt(studioGarmentTextToImageOptionsForSlot('Hair'));
    expect(hairNeg).not.toMatch(/, hair\b/);

    const headOpts = studioGarmentTextToImageOptionsForSlot('Head');
    expect(headOpts.isolated_garment).toBe(true);
    expect(headOpts.worn_tpose_garment).toBe(false);

    const neckOpts = studioGarmentTextToImageOptionsForSlot('Neck');
    expect(neckOpts.isolated_garment).toBe(true);
    expect(neckOpts.worn_tpose_garment).toBe(false);
  });

  it('returns null preview when no modifiers selected', () => {
    expect(previewTextToImagePrompt('a fox', {})).toBeNull();
  });

  it('character gender appends male/female presentation fragments', () => {
    const male = buildTextToImagePrompt('dragon knight', {
      full_body: true,
      character_gender: 'male',
    });
    expect(male).toContain('male presentation');
    expect(male).toContain('masculine proportions');

    const female = buildTextToImagePrompt('dragon knight', {
      full_body: true,
      character_gender: 'female',
    });
    expect(female).toContain('female presentation');
    expect(female).toContain('feminine proportions');

    const creature = normalizeTextToImagePromptOptions({
      creature_rig_ready: true,
      character_gender: 'female',
    });
    expect(creature.character_gender).toBe('');
  });

  it('character ethnicity appends facial-feature fragments', () => {
    const asian = buildTextToImagePrompt('knight', {
      full_body: true,
      character_ethnicity: 'asian',
    });
    expect(asian).toContain('East Asian');

    const cleared = normalizeTextToImagePromptOptions({
      creature_rig_ready: true,
      character_ethnicity: 'asian',
      character_gender: 'male',
    });
    expect(cleared.character_ethnicity).toBe('');
    expect(cleared.character_gender).toBe('');
  });

  it('headless African body colors the skin and keeps spread fingers with nails', () => {
    const prompt = buildTextToImagePrompt('casual streetwear body', {
      ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
      character_ethnicity: 'black',
      character_gender: 'male',
    });
    expect(prompt).toContain('dark brown African human skin');
    expect(prompt).not.toContain('African facial features');
    expect(prompt).toContain('skin-tight male boxer briefs');
    expect(prompt).toContain('fingernail on the thumb and on every finger');
  });

  it('clothed preview uses the ICT head, the complexion swatch, spread fingers, and nails', () => {
    const fair = composeGarbedBodyPreviewPrompt('runner', {
      character_ethnicity: 'black',
      character_gender: 'male',
      skin_tone_phrase: 'warm fair skin tone approximately #f3d2c3',
      skin_tone_hex: '#f3d2c3',
    });
    expect(fair.prompt).toContain('ICT humanoid template head');
    expect(fair.prompt).toContain('not a unique photoreal portrait');
    expect(fair.prompt).toContain('#f3d2c3');
    expect(fair.prompt).toContain('complexion swatch');
    expect(fair.prompt).not.toContain('dark brown African human skin');
    expect(fair.prompt).not.toContain('African facial features');
    expect(fair.prompt).toContain('each finger separately visible');
    expect(fair.prompt).toContain('fingernail on the thumb and on every finger');

    const deep = composeGarbedBodyPreviewPrompt('runner', {
      character_ethnicity: 'white',
      skin_tone_phrase: 'warm very deep skin tone approximately #5c3317',
      skin_tone_hex: '#5c3317',
    });
    expect(deep.prompt).toContain('#5c3317');
    expect(deep.prompt).not.toContain('light European human skin');
  });

  it('headless body complexion follows the swatch instead of the ethnicity fallback', () => {
    const prompt = buildTextToImagePrompt('casual streetwear body', {
      ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
      character_ethnicity: 'black',
      character_gender: 'female',
      skin_tone_phrase: 'cool light skin tone approximately #e6c2a6',
      skin_tone_hex: '#e6c2a6',
    });
    expect(prompt).toContain('#e6c2a6');
    expect(prompt).toContain('complexion swatch');
    expect(prompt).toContain('chest, stomach, arms, hands, and legs');
    expect(prompt).not.toContain('dark brown African human skin');
  });

  it('normalizes head_track on the humanoid wrap options', () => {
    expect(normalizeTextToImagePromptOptions({}).head_track).toBe('meshmonk');
    expect(normalizeTextToImagePromptOptions({ head_track: 'arc2avatar' }).head_track).toBe(
      'arc2avatar',
    );
    expect(normalizeTextToImagePromptOptions({ head_track: 'BOTH' }).head_track).toBe('both');
    expect(normalizeTextToImagePromptOptions({ head_track: 'none' }).head_track).toBe('none');
    expect(normalizeTextToImagePromptOptions({ head_track: 'nope' }).head_track).toBe('meshmonk');
  });

  it('normalizes likeness_source for MeshMonk selfie / body ROI', () => {
    expect(normalizeTextToImagePromptOptions({}).likeness_source).toBe('auto');
    expect(normalizeTextToImagePromptOptions({ likeness_source: 'selfie' }).likeness_source).toBe(
      'selfie',
    );
    expect(
      normalizeTextToImagePromptOptions({ likeness_source: 'body_roi' }).likeness_source,
    ).toBe('body_roi');
    expect(normalizeTextToImagePromptOptions({ likeness_source: 'nope' }).likeness_source).toBe(
      'auto',
    );
  });

  it('appends selfie skin tone phrase to headless body prompts', () => {
    const phrase =
      'warm medium-tan skin tone approximately #c4a484, uniform complexion, consistent neck and arms matching face reference';
    const prompt = buildTextToImagePrompt('casual streetwear body', {
      ...STUDIO_HEADLESS_BODY_TEXT_TO_IMAGE_OPTIONS,
      skin_tone_phrase: phrase,
      skin_tone_hex: '#c4a484',
    });
    expect(prompt).toContain('neck-down');
    expect(prompt).toContain('#c4a484');
    expect(prompt).toContain('consistent neck and arms');

    const garment = buildTextToImagePrompt('red jacket', {
      ...STUDIO_GARMENT_TEXT_TO_IMAGE_OPTIONS,
      skin_tone_phrase: phrase,
    });
    expect(garment).not.toContain('#c4a484');
  });

  it('buildOrthographicMultiviewPrompts returns six consistent views', () => {
    const views = buildOrthographicMultiviewPrompts('dragon knight', {
      full_body: true,
      t_pose: true,
      remove_background: true,
      all_orthographic_views: true,
    });
    expect(views.map((v) => v.viewId)).toEqual([...STUDIO_ORTHOGRAPHIC_VIEW_IDS]);
    expect(views.every((v) => v.prompt.includes('dragon knight'))).toBe(true);
    expect(views.every((v) => v.prompt.includes('character turnaround'))).toBe(true);
    expect(views[0].prompt).toContain('front view');
    expect(views[1].prompt).toContain('back view');
  });

  it('leaves the inches field blank when the height has zero inches', () => {
    expect(cmToFeetInches(182.88).inches).toBe(0);
    expect(heightInchesFieldText(0)).toBe('');
    expect(heightInchesFieldText('0')).toBe('');
    expect(heightInchesFieldText('')).toBe('');
    expect(heightInchesFieldText(11)).toBe('11');
  });

  it('commitBodyWeightInput keeps incomplete lb drafts without wiping', () => {
    expect(commitBodyWeightInput('1', 'lb')).toEqual({ kg: null, committed: false });
    expect(commitBodyWeightInput('15', 'lb')).toEqual({ kg: null, committed: false });
    expect(commitBodyWeightInput('180', 'lb').committed).toBe(true);
    expect(commitBodyWeightInput('180', 'lb').kg).toBeGreaterThan(80);
    expect(commitBodyWeightInput('', 'lb')).toEqual({ kg: null, committed: true });
    expect(commitBodyWeightInput('70', 'kg')).toEqual({ kg: 70, committed: true });
  });

  it('body composition, height, and weight append physique fragments', () => {
    const prompt = buildTextToImagePrompt('streetwear body', {
      body_composition: 'athletic',
      body_height_cm: 185,
      body_weight_kg: 78,
      headless_body: true,
    });
    expect(prompt).toContain('athletic body composition');
    expect(prompt).toContain('185 cm tall');
    expect(prompt).toContain('78 kg body weight');

    const zombie = buildTextToImagePrompt('undead knight', {
      body_composition: 'zombie',
      body_height_cm: 170,
    });
    expect(zombie).toContain('zombie undead body composition');

    const normalized = normalizeTextToImagePromptOptions({
      body_composition: 'undead',
      body_height_cm: '172.4',
      body_weight_kg: '65',
    });
    expect(normalized.body_composition).toBe('zombie');
    expect(normalized.body_height_cm).toBe(172.4);
    expect(normalized.body_weight_kg).toBe(65);

    const garment = buildTextToImagePrompt('hoodie', {
      ...STUDIO_GARMENT_TEXT_TO_IMAGE_OPTIONS,
      body_composition: 'fat',
      body_height_cm: 180,
    });
    expect(garment).not.toContain('fat body composition');
    expect(garment).not.toContain('180 cm');

    const creature = normalizeTextToImagePromptOptions({
      creature_rig_ready: true,
      body_composition: 'curvy',
      body_height_cm: 160,
      body_weight_kg: 55,
    });
    expect(creature.body_composition).toBe('');
    expect(creature.body_height_cm).toBeNull();
    expect(creature.body_weight_kg).toBeNull();
  });

  it('asks Mage to keep only the clothing that belongs on that slot', () => {
    const siblings = [
      'chrome electric cyan circuit-print coat',
      'chrome acid green wear chrome shin guards',
      'chrome electric cyan utility belt',
    ];
    const coat = clothedPreviewGarmentIsolationPrompt(
      'chrome electric cyan circuit-print coat',
      'Chest',
      '',
      siblings,
    );
    expect(coat).toContain('only one clothing piece');
    expect(coat).toContain('stretched straight out to the wrists');
    expect(coat).toContain('The inside of the coat is empty');
    expect(coat).toContain('Erase the shin guards, the belt, and the person');
    expect(coat).toContain('upper-arm bones only');
    expect(coat).not.toContain('Do not redraw the rest of the figure');
    const belt = clothedPreviewGarmentIsolationPrompt('utility belt', 'Waist');
    expect(belt).toContain('only as tall as a belt');
    expect(belt).toContain('no wider than the hips');
    expect(belt).not.toContain('Keep the belt or waist piece');
    const neck = clothedPreviewGarmentIsolationPrompt('collar necklace', 'Neck');
    expect(neck).toContain('only as tall as the neck bone');
    expect(neck).toContain('empty in the middle');
    const legs = clothedPreviewGarmentIsolationPrompt(
      'chrome acid green wear chrome shin guards',
      'Legs',
      '',
      siblings,
    );
    expect(legs).toContain('just below the knee');
    expect(legs).toContain('just above the ankle');
    expect(legs).toContain('Erase the pants');
    expect(legs).not.toContain('acid-green pants');
    expect(legs).not.toMatch(/\bwear\b/);
    const gloves = clothedPreviewGarmentIsolationPrompt('techno gloves', 'Hands');
    expect(gloves).toContain('Each hand stays relaxed and open');
    expect(gloves).toContain('Each finger stays separately visible');
    const cut = clothedPreviewGarmentIsolationPrompt(
      'chrome acid green wear chrome shin guards',
      'Legs',
      '',
      siblings,
      { slotView: true },
    );
    expect(cut).toContain('Erase any fabric along the top edge');
    expect(cut).toContain('Keep those pixels');
    const beltCut = clothedPreviewGarmentIsolationPrompt('utility belt', 'Waist', '', [], { slotView: true });
    expect(beltCut).toContain('not part of the belt');
    expect(cut).toContain('Do not draw clothing that is not already in this cut');
    expect(cut).not.toContain('high-top sneakers');
    expect(cut).not.toContain('Edit this photo so it shows only one clothing piece');
  });
});
