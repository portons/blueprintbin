// Every test reads this small frozen catalog, never the live one in content/.
// The live catalog changes daily: repositories add licenses, guides are
// rewritten, removed and reordered. A test that names a guide names one here.
// Import this file before anything that reads the catalog.
//
// tests/catalog.test.mjs is the one place that reads content/, and it checks
// only rules every entry must keep.
import { fileURLToPath } from 'node:url'
export const fixture = fileURLToPath(
  new URL('./fixtures/content', import.meta.url),
)
export const live = fileURLToPath(new URL('../content', import.meta.url))
process.env.BLUEPRINTBIN_CONTENT = fixture
