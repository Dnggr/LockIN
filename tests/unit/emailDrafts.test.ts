import { describe, expect, it } from 'vitest'
import { blanks, EMAIL_DRAFTS, fill } from '../../src/templates/emailDrafts'

describe('email blanks', () => {
  it('finds distinct names in order and fills a repeated blank everywhere', () => {
    expect(blanks('Dear [Name], at [Company]. [Name]')).toEqual(['Name', 'Company'])
    expect(fill('Dear [Name], at [Company]. [Name]', { Name: 'Ana' })).toBe('Dear Ana, at [Company]. Ana')
  })
  it('leaves lone brackets and empty brackets alone', () => {
    expect(blanks('a [ b [] c [x')).toEqual([])
    expect(fill('a [ b [] c [x', { x: 'y' })).toBe('a [ b [] c [x')
  })
  it('keeps [Name] for an empty value', () => {
    expect(fill('Hi [Name]', { Name: '' })).toBe('Hi [Name]')
  })
  it('built-in drafts each have a subject and blanks', () => {
    expect(EMAIL_DRAFTS.map((d) => d.name)).toEqual(['Internship application', 'Follow-up', 'Thank you', 'Excuse letter'])
    for (const d of EMAIL_DRAFTS) {
      expect(d.subject).not.toBe('')
      expect(blanks(d.subject + '\n' + d.body).length).toBeGreaterThan(0)
    }
  })
})
