import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { keepGoogleClient } from '../../electron/googleClient'

const MINE = { id: 'mine', secret: 's' }
const NONE = { id: '', secret: '' }
let file: string
beforeEach(() => { file = join(mkdtempSync(join(tmpdir(), 'lockin-google-')), 'google-login.json') })

it('a version without one uses the one kept by the version before', () => {
  expect(keepGoogleClient(file, MINE)).toEqual(MINE)
  expect(keepGoogleClient(file, NONE)).toEqual(MINE)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(MINE)
})
it('a new built-in one replaces it; none, or a damaged file, is no error', () => {
  keepGoogleClient(file, { id: 'old', secret: 'o' })
  expect(keepGoogleClient(file, MINE)).toEqual(MINE)
  expect(keepGoogleClient(file, NONE)).toEqual(MINE)
  writeFileSync(file, '{')
  expect(keepGoogleClient(file, NONE)).toEqual(NONE)
})
