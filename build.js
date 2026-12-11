import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { parseHoliday } from './site/holiday.js'

rmSync('dist', { recursive: true, force: true })
cpSync('site', 'dist', { recursive: true })
mkdirSync('dist/holidays')

const index = []
for (const file of readdirSync('holidays').filter((f) => f.endsWith('.json'))) {
  const text = readFileSync(`holidays/${file}`, 'utf8')
  try {
    index.push({ file, name: parseHoliday(text).name })
  } catch (error) {
    console.error(`holidays/${file}: ${error.message}`)
    process.exit(1)
  }
  writeFileSync(`dist/holidays/${file}`, text)
}
index.sort((a, b) => a.name.localeCompare(b.name))
writeFileSync('dist/holidays.json', JSON.stringify(index))
console.log(`Built dist/ with ${index.length} holiday(s)`)
