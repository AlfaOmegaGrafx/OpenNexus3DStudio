/**
 * Suggest a short garment name from a picture of the piece.
 * The vision model is the local VLM, reached through the dev proxy `/__vlm`.
 */

export const GARMENT_NAME_URL = '/__vlm/v1/chat/completions';

/**
 * @param {object|null|undefined} payload
 * @returns {string}
 */
export function garmentNameFromCompletion(payload) {
  const text = payload?.choices?.[0]?.message?.content;
  const line = String(text || '').split('\n')[0].trim().replace(/^["']|["']$/g, '');
  return line.slice(0, 80);
}

/**
 * @param {string} imageUrl http(s) picture of the garment
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<string>}
 */
export async function suggestGarmentName(imageUrl, fetchImpl = globalThis.fetch) {
  const url = String(imageUrl || '').trim();
  if (!/^https?:\/\//i.test(url) || typeof fetchImpl !== 'function') return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetchImpl(GARMENT_NAME_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'vlm',
        max_tokens: 24,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Name this garment in a few words from what it looks like. Reply with the name only.',
              },
              { type: 'image_url', image_url: { url } },
            ],
          },
        ],
      }),
    });
    if (!res?.ok) return '';
    return garmentNameFromCompletion(await res.json());
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}
