import assert from 'node:assert/strict'
import test from 'node:test'
import { append, arrange, edit, nextHue, parseHoliday, setOvernight, toIcs } from '../site/holiday.js'

const trip = [
  { name: 'A', start: '2027-03-25', end: '2027-03-28', hue: 0 }, // spans the UK clock change
  { name: 'B', start: '2027-03-28', end: '2027-04-01', hue: 90 },
  { name: 'C', start: '2027-04-02', end: '2027-04-05', hue: 180 }, // overnight journey
]
const dates = (list) => list.map((d) => `${d.start.slice(5)}/${d.end.slice(5)}`).join(' ')

test('changing the end moves later destinations', () => {
  assert.equal(dates(edit(trip, 0, 'end', 2)), '03-25/03-30 03-30/04-03 04-04/04-07')
})
test('changing the start trades days with the previous destination', () => {
  assert.equal(dates(edit(trip, 1, 'start', -1)), '03-25/03-27 03-27/04-01 04-02/04-05')
})
test('moving stretches the previous destination, and moving the first shifts the holiday', () => {
  assert.equal(dates(edit(trip, 1, 'move', 1)), '03-25/03-29 03-29/04-02 04-03/04-06')
  assert.equal(dates(edit(trip, 0, 'move', -1)), '03-24/03-27 03-27/03-31 04-01/04-04')
})
test('every stay keeps at least one night', () => {
  assert.equal(dates(edit(trip, 1, 'move', -99)), '03-25/03-26 03-26/03-30 03-31/04-03')
  assert.equal(dates(edit(trip, 1, 'start', Infinity)), '03-25/03-31 03-31/04-01 04-02/04-05')
  assert.equal(dates(edit(trip, 2, 'end', -Infinity)), '03-25/03-28 03-28/04-01 04-02/04-03')
})
test('removing, reordering and overnight changes keep the holiday continuous', () => {
  assert.equal(dates(arrange(trip, [1, 2])), '03-25/03-29 03-30/04-02')
  assert.equal(dates(arrange(trip, [1, 0, 2])), '03-25/03-29 03-29/04-01 04-02/04-05')
  assert.equal(dates(setOvernight(trip, 2, false)), '03-25/03-28 03-28/04-01 04-01/04-04')
  assert.equal(dates(setOvernight(trip, 1, true)), '03-25/03-28 03-29/04-02 04-03/04-06')
})
test('new destinations follow the last one, with a distinct colour', () => {
  assert.deepEqual(append(trip, '2000-01-01').at(-1), { name: '', start: '2027-04-05', end: '2027-04-08', hue: 270 })
  const hues = []
  for (let i = 0; i < 16; i++) hues.push(nextHue(hues))
  hues.sort((a, b) => a - b).reduce((a, b) => (assert.ok(b - a >= 22), b))
})
test('files round-trip, and missing colours are filled in', () => {
  const holiday = { name: 'Trip', destinations: trip }
  assert.deepEqual(parseHoliday(JSON.stringify(holiday)), holiday)
  const plain = trip.map(({ hue, ...d }) => d)
  assert.equal(new Set(parseHoliday(JSON.stringify({ name: 'T', destinations: plain })).destinations.map((d) => d.hue)).size, 3)
})
test('duplicate colours in a file are replaced', () => {
  const destinations = trip.map((d) => ({ ...d, hue: 0 }))
  const hues = parseHoliday(JSON.stringify({ name: 'T', destinations })).destinations.map((d) => d.hue)
  assert.equal(hues[0], 0)
  assert.equal(new Set(hues).size, 3)
})
test('ICS export has all-day events that include the last day', () => {
  const ics = toIcs({ name: 'My trip', destinations: [trip[0]] }, new Date('2027-01-02T03:04:05.678Z'))
  assert.equal(ics, ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Holiday planner//EN', 'BEGIN:VEVENT', 'UID:my-trip-0@holiday-planner',
    'DTSTAMP:20270102T030405Z', 'DTSTART;VALUE=DATE:20270325', 'DTEND;VALUE=DATE:20270329', 'SUMMARY:A', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'))
})
test('ICS export escapes text and folds long lines', () => {
  const name = 'Nice, France; a\\b\nEND:VEVENT ' + 'é🏖'.repeat(40)
  const ics = toIcs({ name: 'T', destinations: [{ ...trip[0], name }] })
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.ok(ics.replaceAll('\r\n ', '').includes('SUMMARY:Nice\\, France\\; a\\\\b\\nEND:VEVENT é🏖'))
})
test('invalid files are rejected', () => {
  const withDates = (start, end) => JSON.stringify({ name: 'T', destinations: [trip[0], { name: 'X', start, end }] })
  assert.throws(() => parseHoliday('nope'), /JSON/)
  assert.throws(() => parseHoliday('null'), /name/)
  assert.throws(() => parseHoliday(withDates('2027-03-28', '2027-02-30')), /YYYY-MM-DD/)
  assert.throws(() => parseHoliday(withDates('2027-03-28', '2027-03-28')), /nights/)
  assert.throws(() => parseHoliday(withDates('2027-03-31', '2027-04-02')), /X must start/)
})
