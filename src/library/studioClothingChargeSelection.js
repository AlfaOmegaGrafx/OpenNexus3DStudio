const STORAGE_KEY = 'studio-clothing-charge-selection'

function readMap() {
  try {
    if (typeof sessionStorage === 'undefined') return {}
    const raw = sessionStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeMap(map) {
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* selection still applies for this page load via the last write that succeeded */
  }
}

/**
 * @param {{ appearance_slot?: string, slot?: string, label?: string }} acc
 * @returns {string}
 */
export function clothingChargeKey(acc) {
  const slot = String(acc?.appearance_slot || acc?.slot || '').trim().toLowerCase()
  const label = String(acc?.label || '').trim().toLowerCase()
  if (!slot || !label) return ''
  return `${slot}::${label}`
}

/**
 * Checked accessories join the clothing combo batch. A row with no saved choice is included.
 * @param {{ appearance_slot?: string, slot?: string, label?: string }} acc
 */
export function isClothingAccessoryChargeSelected(acc) {
  const key = clothingChargeKey(acc)
  if (!key) return false
  const map = readMap()
  if (!Object.prototype.hasOwnProperty.call(map, key)) return true
  return Boolean(map[key])
}

/**
 * @param {{ appearance_slot?: string, slot?: string, label?: string }} acc
 * @param {boolean} selected
 */
export function setClothingAccessoryChargeSelected(acc, selected) {
  const key = clothingChargeKey(acc)
  if (!key) return
  const map = readMap()
  map[key] = Boolean(selected)
  writeMap(map)
}
