import { describe, expect, test } from 'bun:test'
import {
  normalizePersonName,
  PERSON_NAME_MAX_LENGTH,
  personDisplayName,
  personInitials,
} from './person-name'

describe('normalizePersonName', () => {
  test('keeps names as written: Unicode, diacritics, apostrophes, hyphens, multiple words', () => {
    for (const name of [
      'Zoë',
      "O'Brien",
      'Jean-Luc',
      'Anna Maria',
      'van der Berg',
      'Łukasz',
      '李',
      'محمد',
      'Ólafur',
    ]) {
      expect(normalizePersonName(name)).toBe(name)
    }
  })

  test('trims, collapses whitespace and composes to NFC', () => {
    expect(normalizePersonName('  Anna \t  Maria\n')).toBe('Anna Maria')
    expect(normalizePersonName('Zoë')).toBe('Zoë')
  })

  test('rejects control, surrogate and invisible format characters, but keeps joiners', () => {
    for (const bad of [
      'Jane\u0000',
      'Jane\u0007',
      '\u200B',
      'Ja\u200Bne',
      'Jane\u202E',
      'Jane\u2066x',
      'Jane\uD800',
    ]) {
      expect(normalizePersonName(bad)).toBeNull()
    }
    // Directional marks of right-to-left scripts are legitimate in pasted names.
    expect(normalizePersonName('\u200Fשלום\u200E')).toBe('\u200Fשלום\u200E')
    expect(normalizePersonName('\u061Cمحمد')).toBe('\u061Cمحمد')
    expect(normalizePersonName('می\u200Cخواهم')).toBe('می\u200Cخواهم')
    // A byte order mark is invisible, so it is refused, not turned into a space.
    expect(normalizePersonName('\uFEFFJane')).toBeNull()
    expect(normalizePersonName('A\uFEFFB')).toBeNull()
    expect(normalizePersonName('-')).toBeNull()
    expect(normalizePersonName("'")).toBeNull()
    expect(normalizePersonName('3')).toBe('3')
  })

  test('rejects empty, blank, non-string and over-long values', () => {
    for (const bad of ['', '   ', '\n\t', null, undefined, 1, {}, ['a']]) {
      expect(normalizePersonName(bad)).toBeNull()
    }
    expect(normalizePersonName('a'.repeat(PERSON_NAME_MAX_LENGTH))).not.toBeNull()
    expect(normalizePersonName('a'.repeat(PERSON_NAME_MAX_LENGTH + 1))).toBeNull()
  })
})

describe('display name and initials', () => {
  test('composes first and last name', () => {
    expect(personDisplayName({ firstName: 'Jane', lastName: 'Doe' })).toBe('Jane Doe')
    expect(personDisplayName({ firstName: ' Anna  Maria ', lastName: 'van der Berg' })).toBe(
      'Anna Maria van der Berg'
    )
    expect(personDisplayName({ firstName: 'Jane' })).toBe('Jane')
    expect(personDisplayName({ lastName: 'Doe' })).toBe('Doe')
    expect(personDisplayName(null)).toBe('')
    expect(personDisplayName({ firstName: 3, lastName: {} })).toBe('')
  })

  test('initials use the first letter of each name by grapheme', () => {
    expect(personInitials({ firstName: 'jane', lastName: 'doe' })).toBe('JD')
    expect(personInitials({ firstName: 'Ólafur', lastName: 'Łukasz' })).toBe('ÓŁ')
    expect(personInitials({ firstName: '𠮷田', lastName: '李' })).toBe('𠮷李')
    expect(personInitials({ firstName: 'E\u0301mile', lastName: 'Ng' })).toBe('\u00c9N')
  })

  test('falls back to the email, then a question mark', () => {
    expect(personInitials({}, 'kl.napierala@example.test')).toBe('K')
    expect(personInitials({ firstName: ' ', lastName: '' })).toBe('?')
    expect(personInitials(undefined)).toBe('?')
  })
})
