import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createKreaComposableAvatarBodyTemplate,
  setPromptText,
  setClothingText,
  updateNode,
} from '../library/studioGraph.js';
import { resumeGarbedBodyPreview } from '../library/studioGraphExecutor.js';
import { listStudioClothingCardItems } from '../library/studioCardPreview.js';

const dl = (id) => `/api/v1/system/jobs/${id}/download`;

describe('pt191u clothing cards match the clothed preview', () => {
  it('clothing lines with no run result still get a card (bodysuit, hair)', () => {
    const accessories = [
      { label: 'coat', appearance_slot: 'Chest', object_name: 'coat_c' },
      { label: 'bodysuit', appearance_slot: 'Body', object_name: 'bodysuit_b' },
      { label: 'locs', appearance_slot: 'Hair', object_name: 'locs_h' },
    ];
    const results = [{ label: 'coat', appearance_slot: 'Chest', meshUrl: dl('17b04de9'), traitUrl: null }];
    const items = listStudioClothingCardItems(results, accessories);
    expect(items.map((i) => i.appearance_slot)).toEqual(['Chest', 'Body', 'Hair']);
    expect(items[0].meshUrl).toBe(dl('17b04de9'));
    expect(items[1].placeholder).toBe(true);
    expect(listStudioClothingCardItems([], accessories)).toHaveLength(3);
  });

  it('the clothed preview prompt uses the stored clothing list (coat kept with bodysuit)', async () => {
    const text = 'Chest: long coat\nBody: techno bodysuit';
    let project = createKreaComposableAvatarBodyTemplate({ prompt: 'runner', projectName: 'P191', clothingText: text });
    project = setPromptText(project, 'runner');
    project = setClothingText(project, text);
    const clothing = project.nodes.find((n) => n.kind === 'appearance_clothing');
    project = updateNode(project, clothing.id, {
      data: {
        accessories: [
          { label: 'long coat', appearance_slot: 'Chest', object_name: 'coat_c' },
          { label: 'techno bodysuit', appearance_slot: 'Body', object_name: 'suit_b' },
        ],
      },
    });
    const image = project.nodes.find((n) => n.kind === 'text_to_image');
    project = updateNode(project, image.id, {
      status: 'completed',
      data: { imageUrl: dl('nude-body'), jobId: 'nude-body' },
    });
    const createAndStartTask = vi.fn(async () => ({
      job_id: 'garbed-1', feature: 'text_to_image', status: 'completed', image_url: dl('garbed-1'),
    }));
    await resumeGarbedBodyPreview(project, { createAndStartTask, listTasks: () => [], apiEndpoint: 'http://127.0.0.1:7842' });
    const prompt = createAndStartTask.mock.calls[0][0].prompt;
    expect(prompt).toContain('long coat');
    expect(prompt).toContain('techno bodysuit');
  });

  it('the combined outfit card renders with a placeholder when there is no outfit', () => {
    const src = readFileSync(
      `${process.cwd()}/src/components/studio/StudioStagePreviews.jsx`, "utf8");
    expect(src).toContain('combinedOutfitUrl || combinedOutfitError || clothingNode ?');
    expect(src).toContain('No combined outfit yet.');
    expect(src).toContain('Upload image');
    expect(src).toContain('Build outfit');
    expect(src).toContain("'Lock'");
    expect(src).toContain('combinedOutfitStale');
  });
});
