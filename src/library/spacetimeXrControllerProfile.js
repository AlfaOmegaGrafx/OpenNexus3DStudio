/**
 * Space-Time XR controller map.
 * A Pico browser keeps Pico bindings. Galaxy XR keeps Galaxy bindings.
 */

/**
 * @param {XRInputSource[]} [sources]
 * @param {string} [userAgent]
 * @returns {'pico'|'galaxy'}
 */
export function resolveSpacetimeControllerProfile(sources = [], userAgent = '') {
  const ua = String(userAgent || '');
  if (/pico/i.test(ua)) return 'pico';
  const profiles = sources
    .flatMap((source) => (Array.isArray(source?.profiles) ? source.profiles : []))
    .join(' ');
  if (/pico/i.test(profiles)) return 'pico';
  return 'galaxy';
}
