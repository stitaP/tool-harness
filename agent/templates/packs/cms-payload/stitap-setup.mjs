// Adds the stitaP content contract (Pages collection, Site global) to payload.config.ts. Run once after create.
import { readFileSync, writeFileSync } from 'node:fs'

const file = 'src/payload.config.ts'
let s = readFileSync(file, 'utf8')
if (s.includes("from './collections/Pages'")) { console.log('content contract already in payload.config.ts'); process.exit(0) }
const imports = [...s.matchAll(/^import .*$/gm)]
if (!imports.length) throw new Error(`${file}: no import lines found`)
const last = imports[imports.length - 1]
s = s.slice(0, last.index + last[0].length) + "\nimport { Pages } from './collections/Pages'\nimport { Site } from './globals/Site'" + s.slice(last.index + last[0].length)
if (!/collections:\s*\[/.test(s)) throw new Error(`${file}: no "collections: [" found`)
s = s.replace(/collections:\s*\[/, 'collections: [Pages, ')
if (/globals:\s*\[/.test(s)) s = s.replace(/globals:\s*\[/, 'globals: [Site, ')
else s = s.replace(/collections:\s*\[[^\]]*\],?/, (m) => `${m.replace(/,?$/, ',')}\n  globals: [Site],`)
writeFileSync(file, s)
console.log('added Pages and Site to payload.config.ts')
