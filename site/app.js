import { addDays, append, arrange, daysBetween, edit, gapBefore, nights, parseHoliday, setOvernight, slug, toIcs } from './holiday.js'

const $ = (id) => document.getElementById(id)
const calendar = $('calendar')
const weeks = $('weeks')
const list = $('list')

const format = (iso, options) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options })
const monthStart = (iso) => `${iso.slice(0, 7)}-01`
const monday = (iso) => addDays(iso, -((new Date(iso).getUTCDay() + 6) % 7))
const now = new Date()
const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10)

let holiday = { name: '', destinations: [] }
let published = '' // file name of the published holiday on screen, or '' when editing the draft
let drag = null

const isOn = (button) => button.ariaPressed === 'true'
const root = document.documentElement
const themes = document.querySelectorAll('#theme button')
const showTheme = () => themes.forEach((button) => (button.ariaPressed = button.value === root.dataset.theme))
for (const button of themes) {
  button.onclick = () => {
    root.dataset.theme = button.value
    showTheme()
    localStorage.theme = button.value
  }
}
showTheme()

const say = (text) => ($('message').textContent = text)

/** An in-page confirm(): browser dialogs block automation such as Claude in Chrome. */
function ask(question, action) {
  $('question').textContent = question
  $('confirm').textContent = action
  $('dialog').returnValue = ''
  $('dialog').showModal()
  return new Promise((resolve) => ($('dialog').onclose = () => resolve($('dialog').returnValue === 'yes')))
}

// --- Draft storage, published files, import and export ---

const readDraft = () => {
  const text = localStorage.getItem('draft')
  return text && parseHoliday(text)
}

const save = () => {
  try {
    localStorage.setItem('draft', JSON.stringify(holiday))
  } catch {
    say('Your browser could not save this draft. Export it to keep your changes.')
  }
}

function open(next, file = '') {
  holiday = next
  published = file
  history.replaceState(null, '', file ? `#${encodeURIComponent(file)}` : location.pathname + location.search)
  say('')
  $('picker').value = file
  $('editor').disabled = !!file
  $('published').hidden = !file
  calendar.classList.toggle('editable', !file)
  $('name').value = holiday.name
  renderList()
  render()
  goToMonth(holiday.destinations[0]?.start ?? today, 'instant')
}

async function openPublished(file) {
  const response = await fetch(`holidays/${encodeURIComponent(file)}`, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`There is no published holiday called ${file}.`)
  open(parseHoliday(await response.text()), file)
}

function openDraft() {
  let draft
  try {
    draft = readDraft()
  } catch (error) {
    open({ name: '', destinations: [] })
    return say(`Your saved draft could not be read. ${error.message}`)
  }
  open(draft || { name: '', destinations: [] })
}

async function replaceDraft(next) {
  let draft
  try {
    draft = readDraft()
  } catch {} // an unreadable draft has nothing to protect
  const question = `This replaces your draft, “${draft?.name}”. Export it first if you want to keep it.`
  if (draft?.destinations.length && !(await ask(question, 'Replace draft'))) return
  open(next)
  save()
}

$('picker').onchange = async (event) => {
  const file = event.target.value
  if (!file) return openDraft()
  try {
    await openPublished(file)
  } catch (error) {
    event.target.value = published
    say(error.message)
  }
}
$('new').onclick = () => replaceDraft({ name: '', destinations: [] })
$('copy').onclick = () => replaceDraft(holiday)
$('file').onchange = async (event) => {
  const [file] = event.target.files
  if (!file) return
  try {
    await replaceDraft(parseHoliday(await file.text()))
  } catch (error) {
    say(`${file.name} was not imported. ${error.message}`)
  }
  event.target.value = '' // so the same file can be chosen again
}
function download(extension, type, write) {
  const complete = parseHoliday(JSON.stringify(holiday)) // fills in blank names
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([write(complete)], { type }))
  link.download = `${published ? published.replace(/\.json$/, '') : slug(complete.name)}.${extension}`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
$('export').onclick = () => download('json', 'application/json', (complete) => JSON.stringify(complete, null, 2) + '\n')
$('ics').onclick = () => download('ics', 'text/calendar', (complete) => toIcs(complete))

// --- Destination list ---

function change(destinations, rebuildList = false) {
  holiday.destinations = destinations
  say('')
  if (rebuildList) renderList()
  render()
  if (!drag) save()
}

function renderList() {
  list.replaceChildren(...holiday.destinations.map((_, i) => {
    const row = $('row').content.firstElementChild.cloneNode(true)
    const find = (selector) => row.querySelector(selector)
    const all = () => holiday.destinations
    const order = () => all().map((_, j) => j)

    find('.name').value = all()[i].name
    find('.name').oninput = (event) => change(all().map((d, j) => (j === i ? { ...d, name: event.target.value } : d)))

    const swap = (a, b) => {
      const next = order()
      ;[next[a], next[b]] = [next[b], next[a]]
      change(arrange(all(), next), true)
      list.children[i === a ? b : a].querySelector('.name').focus()
    }
    find('.up').disabled = i === 0
    find('.up').onclick = () => swap(i, i - 1)
    find('.down').disabled = i === all().length - 1
    find('.down').onclick = () => swap(i, i + 1)
    find('.remove').onclick = async () => {
      if (await ask(`Remove ${all()[i].name || 'this destination'}? Later destinations move earlier to close the gap.`, 'Remove')) {
        change(arrange(all(), order().filter((j) => j !== i)), true)
      }
    }

    for (const key of ['start', 'end']) {
      const input = find(`.${key}`)
      const explain = () => {
        const limit = (iso) => format(iso, { day: 'numeric', month: 'short', year: 'numeric' })
        say(`${all()[i].name || 'This destination'} needs a ${key} date between ${limit(input.min)} and ${limit(input.max)}.`)
      }
      input.onchange = () => {
        if (!input.checkValidity()) {
          if (input.value >= '1900') explain() // earlier years are a year still being typed
          return
        }
        const kind = key === 'start' && i === 0 ? 'move' : key
        change(edit(all(), i, kind, daysBetween(all()[i][key], input.value)))
        reveal(i)
      }
      input.onblur = () => {
        if (!input.checkValidity()) explain()
        input.value = all()[i][key]
      }
    }

    find('.overnight').hidden = i === 0
    find('.overnight button').onclick = (event) => change(setOvernight(all(), i, !isOn(event.currentTarget)))
    row.addEventListener('focusin', () => reveal(i))
    return row
  }))
}

const focusName = (i) => list.children[i].querySelector('.name').focus()

function syncList() {
  const all = holiday.destinations
  all.forEach((d, i) => {
    const row = list.children[i]
    const start = row.querySelector('.start')
    const end = row.querySelector('.end')
    row.style.setProperty('--hue', d.hue)
    // Every control gets a unique name, for screen readers and browser automation.
    const name = d.name || `Destination ${i + 1}`
    const labels = {
      '.name': `Destination ${i + 1} name`, '.up': `Move ${name} earlier`, '.down': `Move ${name} later`, '.remove': `Remove ${name}`,
      '.start': `${name} start date`, '.end': `${name} end date`, '.overnight button': `Overnight journey here, to ${name}`,
    }
    for (const [selector, label] of Object.entries(labels)) row.querySelector(selector).ariaLabel = label
    start.min = i ? edit(all, i, 'start', -Infinity)[i].start : '1900-01-01'
    start.max = i ? edit(all, i, 'start', Infinity)[i].start : '2199-12-31'
    end.min = edit(all, i, 'end', -Infinity)[i].end
    end.max = edit(all, i, 'end', Infinity)[i].end
    // Writing to the field being typed in would reset the cursor.
    if (start !== document.activeElement) start.value = d.start
    if (end !== document.activeElement) end.value = d.end
    const count = nights(d)
    row.querySelector('.nights').textContent = `${count} night${count === 1 ? '' : 's'}`
    row.querySelector('.overnight button').ariaPressed = gapBefore(all, i) === 1
  })
  const long = { day: 'numeric', month: 'long', year: 'numeric' }
  $('summary').textContent = all.length
    ? `${format(all[0].start, long)} to ${format(all.at(-1).end, long)}, ${daysBetween(all[0].start, all.at(-1).end)} nights`
    : 'Add your first destination, then set its dates here or drag it on the calendar.'
}

$('name').oninput = (event) => {
  holiday.name = event.target.value
  save()
}
$('add').onclick = () => {
  change(append(holiday.destinations, today), true)
  list.lastElementChild.querySelector('.name').focus()
}

// --- Calendar ---

const rowHeight = () => weeks.firstElementChild.getBoundingClientRect().height
const rowOf = (iso) => Math.floor(daysBetween(weeks.dataset.start, iso) / 7)
let topWeek = monday(today)
let restingWeek = null // the month we last settled on
let heading = null // where a scroll started by the app is going, until it arrives or the user takes over

const scrollToRow = (row, behavior = 'auto') => calendar.scrollTo({ top: row * rowHeight(), behavior })
function goToMonth(iso, behavior) {
  heading = restingWeek = monday(monthStart(iso))
  if (heading < weeks.dataset.start || rowOf(heading) > weeks.children.length - 6) heading = null
  else scrollToRow(rowOf(heading), behavior)
  if (heading && behavior === 'instant') topWeek = heading
}
const shownMonth = () => monthStart(addDays(topWeek, 6))

function reveal(i) {
  const { start, end } = holiday.destinations[i]
  const top = rowOf(topWeek)
  if (rowOf(end) < top || rowOf(start) > top + 5) goToMonth(start)
}

/** Draw every week from the year before the holiday to the year after it. */
function renderWeeks() {
  const all = holiday.destinations
  const firstYear = Number((all[0]?.start ?? today).slice(0, 4)) - 1
  const lastYear = Number((all.at(-1)?.end ?? today).slice(0, 4)) + 1
  const start = monday(`${firstYear}-01-01`)
  const end = `${lastYear + 1}-01-14` // far enough for the last December to reach the top
  if (weeks.dataset.start === start && weeks.dataset.end === end) return
  weeks.dataset.start = start
  weeks.dataset.end = end

  const rows = []
  for (let date = start; date <= end; ) {
    const week = document.createElement('div')
    week.className = 'week'
    for (let i = 0; i < 7; i++, date = addDays(date, 1)) {
      const first = date.endsWith('-01')
      const day = document.createElement('div')
      day.className = 'day'
      day.classList.toggle('odd', Number(date.slice(5, 7)) % 2 === 1)
      day.classList.toggle('first', first)
      day.classList.toggle('today', date === today)
      const time = document.createElement('time')
      time.dateTime = date
      time.ariaLabel = format(date, { day: 'numeric', month: 'long', year: 'numeric' })
      time.textContent = first ? format(date, { day: 'numeric', month: 'short' }) : Number(date.slice(8))
      day.append(time)
      week.append(day)
      if (first) week.classList.add('first')
    }
    rows.push(week)
  }
  weeks.replaceChildren(...rows)
  scrollToRow(Math.min(Math.max(rowOf(topWeek), 0), rows.length - 6), 'instant')
}

function renderBars() {
  const all = holiday.destinations
  for (const bar of weeks.querySelectorAll('.bar')) bar.remove()
  all.forEach((d, i) => {
    const sharesStart = i > 0 && gapBefore(all, i) === 0
    const sharesEnd = i < all.length - 1 && gapBefore(all, i + 1) === 0
    // Positions are in days from the top of the calendar; a shared travel day is split at midday.
    const from = daysBetween(weeks.dataset.start, d.start) + (sharesStart ? 0.5 : 0)
    const to = daysBetween(weeks.dataset.start, d.end) + (sharesEnd ? 0.5 : 1)
    for (let row = Math.floor(from / 7); row * 7 < to; row++) {
      const left = Math.max(from - row * 7, 0)
      const right = Math.min(to - row * 7, 7)
      const starts = row === Math.floor(from / 7)
      const ends = to <= (row + 1) * 7
      const bar = document.createElement('div')
      bar.className = 'bar'
      bar.classList.toggle('starts', starts)
      bar.classList.toggle('ends', ends)
      bar.classList.toggle('cut-start', starts && sharesStart)
      bar.classList.toggle('cut-end', ends && sharesEnd)
      bar.style.cssText = `--hue:${d.hue};left:${(left / 7) * 100}%;right:${(1 - right / 7) * 100}%`
      bar.dataset.index = i
      bar.title = `${d.name || 'Untitled'}, ${format(d.start, { day: 'numeric', month: 'short' })} to ${format(d.end, { day: 'numeric', month: 'short' })}`
      const label = document.createElement('span')
      label.textContent = right - left >= 1 ? d.name || 'Untitled' : ''
      bar.append(label)
      if (!published) {
        label.role = 'button'
        label.tabIndex = -1
        label.ariaLabel = `${bar.title}: drag to move, click to edit`
        label.onclick = () => focusName(i)
        for (const kind of [starts && 'start', ends && 'end'].filter(Boolean)) {
          const handle = document.createElement('i')
          handle.dataset.kind = kind
          handle.role = 'button'
          handle.tabIndex = -1
          handle.ariaLabel = `Drag to change ${d.name || 'Untitled'} ${kind} date`
          bar.append(handle)
        }
      }
      weeks.children[row]?.append(bar)
    }
  })
}

function render() {
  if (!drag) renderWeeks() // extending the calendar mid-drag would move it under the pointer
  renderBars()
  syncList()
  $('trip').disabled = $('ics').disabled = !holiday.destinations.length
}

let drawnHeight = 0
function showMonth() {
  if (rowHeight() !== drawnHeight) return // mid-resize; the observer below restores the position first
  topWeek = addDays(weeks.dataset.start, Math.round(calendar.scrollTop / rowHeight()) * 7)
  $('month').textContent = format(shownMonth(), { month: 'long', year: 'numeric' })
}
calendar.addEventListener('scroll', showMonth)

// CSS scroll snapping bounces a single mouse wheel notch back to the same month in Chromium, so snap here instead:
// to the nearest month or, when that is the month we were already on, to the next one in the direction of travel.
function snapToMonth() {
  if (drag) return
  if (heading) {
    const row = rowOf(heading)
    if (Math.abs(calendar.scrollTop / rowHeight() - row) > 0.03) return scrollToRow(row)
    heading = null
  }
  if (!isOn($('snap'))) return
  const months = [...weeks.children].flatMap((week, row) => (week.classList.contains('first') ? row : []))
    .filter((row) => row <= weeks.children.length - 6)
  const position = calendar.scrollTop / rowHeight()
  let nearest = months.reduce((a, b) => (Math.abs(b - position) < Math.abs(a - position) ? b : a))
  const moved = position - nearest
  if (restingWeek === addDays(weeks.dataset.start, nearest * 7) && Math.abs(moved) > 0.03) {
    nearest = months[months.indexOf(nearest) + Math.sign(moved)] ?? nearest
  }
  restingWeek = addDays(weeks.dataset.start, nearest * 7)
  if (Math.abs(position - nearest) > 0.03) {
    heading = restingWeek
    scrollToRow(nearest)
  }
}
// A timer rather than the scrollend event, which Firefox does not always send and older Safari lacks.
let settling
let touching = false
function settleSoon() {
  clearTimeout(settling)
  if (!touching) settling = setTimeout(snapToMonth, 150)
}
calendar.addEventListener('scroll', settleSoon)
for (const type of ['touchstart', 'touchend', 'touchcancel']) {
  calendar.addEventListener(type, (event) => {
    touching = event.touches.length > 0
    settleSoon()
  }, { passive: true })
}
for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
  calendar.addEventListener(type, () => (heading = null), { passive: true })
}
$('snap').onclick = () => {
  $('snap').ariaPressed = !isOn($('snap'))
  restingWeek = null
  snapToMonth()
}
$('previous').onclick = () => goToMonth(addDays(shownMonth(), -1))
$('next').onclick = () => goToMonth(addDays(shownMonth(), 31))
$('trip').onclick = () => goToMonth(holiday.destinations[0].start)

// --- Dragging ---

function dayUnderPointer() {
  const box = weeks.getBoundingClientRect()
  const column = Math.min(Math.max(Math.floor(((drag.x - box.left) / box.width) * 7), 0), 6)
  return Math.floor((drag.y - box.top) / rowHeight()) * 7 + column
}

function updateDrag() {
  const days = dayUnderPointer() - drag.from
  if (days === drag.days) return
  drag.days = days
  drag.moved = true
  change(edit(drag.original, drag.index, drag.kind, days))
}

function scrollWhileDragging() {
  if (!drag) return
  const box = calendar.getBoundingClientRect()
  const direction = drag.y < box.top + 36 ? -1 : drag.y > box.bottom - 36 ? 1 : 0
  if (direction && drag.moved) {
    calendar.scrollBy({ top: direction * 6, behavior: 'instant' })
    updateDrag()
  }
  requestAnimationFrame(scrollWhileDragging)
}

function endDrag(cancelled) {
  if (!drag) return
  const { original, index, moved } = drag
  drag = null
  calendar.classList.remove('dragging')
  if (cancelled) change(original)
  else if (moved) change(holiday.destinations)
  else focusName(index)
  restingWeek = null
  snapToMonth()
}

calendar.addEventListener('pointerdown', (event) => {
  const bar = event.target.closest('.bar')
  if (!bar || published || drag || event.button) return
  event.preventDefault()
  document.activeElement.blur() // finish any date being typed
  drag = {
    pointer: event.pointerId, x: event.clientX, y: event.clientY, days: 0, moved: false,
    index: Number(bar.dataset.index), kind: event.target.dataset.kind ?? 'move', original: holiday.destinations,
  }
  drag.from = dayUnderPointer()
  calendar.setPointerCapture(event.pointerId)
  calendar.classList.add('dragging')
  requestAnimationFrame(scrollWhileDragging)
})
function followPointer(event) {
  if (event.pointerId !== drag?.pointer) return
  drag.x = event.clientX
  drag.y = event.clientY
  updateDrag()
  if (event.type === 'pointerup') endDrag(false)
}
calendar.addEventListener('pointermove', followPointer)
calendar.addEventListener('pointerup', followPointer)
calendar.addEventListener('pointercancel', (event) => event.pointerId === drag?.pointer && endDrag(true))
addEventListener('keydown', (event) => event.key === 'Escape' && endDrag(true))

// --- Start ---

let index = []
let problem = ''
try {
  const response = await fetch('holidays.json', { cache: 'no-cache' })
  if (!response.ok) throw new Error()
  index = await response.json()
} catch {
  problem = 'The published holidays could not be loaded. You can still plan a new one.'
}
$('picker').append(new Option('My draft', ''))
if (index.length) {
  const group = document.createElement('optgroup')
  group.label = 'Published'
  group.append(...index.map(({ file, name }) => new Option(name, file)))
  $('picker').append(group)
}

// A link to a holiday wins, then this browser's draft, then the first published holiday.
const linked = decodeURIComponent(location.hash.slice(1))
try {
  if (linked) await openPublished(linked)
  else if (!localStorage.getItem('draft') && index.length) await openPublished(index[0].file)
  else openDraft()
} catch (error) {
  openDraft()
  problem ||= error.message
}
if (problem) say(problem)
new ResizeObserver(() => {
  drawnHeight = rowHeight()
  scrollToRow(rowOf(topWeek), 'instant')
  showMonth()
}).observe(calendar)
