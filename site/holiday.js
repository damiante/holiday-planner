// Pure holiday logic, shared by the app, the build and the tests.
// Dates are ISO strings (YYYY-MM-DD) handled in UTC, so they compare as text and ignore daylight saving.

const MAX_NIGHTS = 366
const DAY_MS = 864e5

export const addDays = (iso, days) => new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
export const nights = (d) => daysBetween(d.start, d.end)

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const shift = (d, days) => ({ ...d, start: addDays(d.start, days), end: addDays(d.end, days) })

/** 0 when destination i starts the day the previous one ends, 1 when the journey there is overnight. */
export const gapBefore = (list, i) => (i ? daysBetween(list[i - 1].end, list[i].start) : 0)

/**
 * Change destination i by a number of days, keeping the holiday continuous:
 *   move  - it and everything after it move; the previous stay stretches or shrinks to meet it
 *   start - days are traded with the previous stay
 *   end   - the stay gets longer or shorter and everything after it moves
 * Every stay keeps at least one night.
 */
export function edit(list, i, kind, days) {
  const length = nights(list[i])
  if (kind === 'end') days = clamp(days, 1 - length, MAX_NIGHTS - length)
  if (kind === 'start') days = clamp(days, length - MAX_NIGHTS, length - 1)
  if (kind !== 'end' && i) {
    const previous = nights(list[i - 1])
    days = clamp(days, 1 - previous, MAX_NIGHTS - previous)
  }
  return list.map((d, j) => {
    if (j === i - 1 && kind !== 'end') return { ...d, end: addDays(d.end, days) }
    if (j === i && kind === 'start') return { ...d, start: addDays(d.start, days) }
    if (j === i && kind === 'end') return { ...d, end: addDays(d.end, days) }
    return j >= i && kind !== 'start' ? shift(d, days) : d
  })
}

export const setOvernight = (list, i, overnight) =>
  list.map((d, j) => (j >= i ? shift(d, Number(overnight) - gapBefore(list, i)) : d))

/** Rebuild the sequence from the given indexes (reordered or with some left out), keeping the holiday's start date. */
export function arrange(list, order) {
  let end
  return order.map((i, position) => {
    const start = position ? addDays(end, gapBefore(list, i)) : list[0].start
    end = addDays(start, nights(list[i]))
    return { ...list[i], start, end }
  })
}

/** The hue in the middle of the widest unused stretch of the colour wheel. */
export function nextHue(hues) {
  if (!hues.length) return 210
  const sorted = [...hues].sort((a, b) => a - b)
  let best = { size: 0 }
  sorted.forEach((hue, i) => {
    const size = (sorted[i + 1] ?? sorted[0] + 360) - hue
    if (size > best.size) best = { hue, size }
  })
  return Math.round(best.hue + best.size / 2) % 360
}

export const append = (list, today) => {
  const start = list.at(-1)?.end ?? today
  return [...list, { name: '', start, end: addDays(start, 3), hue: nextHue(list.map((d) => d.hue)) }]
}

const isDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && addDays(value, 0) === value && value >= '1900'

/** Parse a holiday file. Throws an Error with a readable message if it is not a valid, continuous holiday. */
export function parseHoliday(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This is not a JSON file.')
  }
  if (typeof data?.name !== 'string' || !Array.isArray(data.destinations)) {
    throw new Error('A holiday needs a "name" and a list of "destinations".')
  }
  const destinations = data.destinations.map((d, i) => {
    if (typeof d?.name !== 'string') throw new Error(`Destination ${i + 1} needs a name.`)
    const name = d.name.trim() || 'Untitled'
    if (!isDate(d.start) || !isDate(d.end)) throw new Error(`${name} needs start and end dates written as YYYY-MM-DD.`)
    if (nights(d) < 1 || nights(d) > MAX_NIGHTS) throw new Error(`${name} must last between 1 and ${MAX_NIGHTS} nights.`)
    return { name, start: d.start, end: d.end, hue: d.hue }
  })
  destinations.forEach((d, i) => {
    if (![0, 1].includes(gapBefore(destinations, i))) {
      throw new Error(`${d.name} must start on the day ${destinations[i - 1].name} ends, or the day after.`)
    }
  })
  const validHue = (hue) => Number.isFinite(hue) && hue >= 0 && hue < 360
  for (const d of destinations) {
    const taken = destinations.find((other) => other.hue === d.hue) !== d
    if (!validHue(d.hue) || taken) d.hue = nextHue(destinations.map((other) => other.hue).filter(validHue))
  }
  return { name: data.name.trim() || 'Untitled holiday', destinations }
}

export const slug = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'holiday'

/** iCalendar lines hold at most 75 bytes; longer ones continue on a line starting with a space. */
function fold(line) {
  let folded = ''
  let size = 0
  for (const character of line) {
    const bytes = new TextEncoder().encode(character).length
    if (size + bytes > 75) {
      folded += '\r\n '
      size = 1
    }
    folded += character
    size += bytes
  }
  return folded
}

/** The holiday as an iCalendar (RFC 5545) file with one all-day event per destination. */
export function toIcs({ name, destinations }, now = new Date()) {
  const date = (iso) => iso.replaceAll('-', '')
  const text = (value) => value.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '')
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Holiday planner//EN',
    ...destinations.flatMap((d) => [
      'BEGIN:VEVENT',
      // A hue is unique to a destination and survives edits, so importing again can update the same event.
      `UID:${encodeURIComponent(slug(name))}-${d.hue}@holiday-planner`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date(d.start)}`,
      `DTEND;VALUE=DATE:${date(addDays(d.end, 1))}`, // the end date is exclusive
      `SUMMARY:${text(d.name)}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].map((line) => fold(line) + '\r\n').join('')
}
