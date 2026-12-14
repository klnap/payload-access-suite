/**
 * The one definition of a person's name: normalization, display composition and initials.
 * `firstName` and `lastName` are the authoritative identity fields; every display value and the
 * Better Auth `name` are derived from them here and never stored separately.
 */

/** Per-field limit; generous for compound given names and surnames. */
export const PERSON_NAME_MAX_LENGTH = 120

/** Shown wherever a name is refused, so an invalid name is never reported as merely empty. */
export const PERSON_NAME_REQUIREMENT =
  'a name of 1 to 120 characters with at least one letter, mark or digit and no control or invisible characters'

const UNSAFE_CHARACTER = /[\p{Cc}\p{Cs}]|(?!\u200C|\u200D|\u200E|\u200F|\u061C)\p{Cf}/u
const LETTER_MARK_OR_DIGIT = /[\p{L}\p{M}\p{N}]/u

/**
 * Trimmed, NFC-normalized, internal whitespace collapsed to single spaces. Returns `null` for anything
 * that is not a non-empty string within the limit. No script, punctuation or case rules: names are
 * stored as the person writes them.
 */
export function normalizePersonName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  // A byte order mark is invisible but counts as whitespace in JavaScript: refuse it rather than turn it into a space.
  if (value.includes('\uFEFF')) return null
  const name = value.normalize('NFC').replace(/\s+/gu, ' ').trim()
  if (name.length === 0 || name.length > PERSON_NAME_MAX_LENGTH) return null
  // Control, surrogate and invisible format characters (zero-width, bidi overrides) are not part of a name;
  // joiners and the directional marks of right-to-left scripts stay. A name needs at least one letter, mark or digit.
  if (UNSAFE_CHARACTER.test(name) || !LETTER_MARK_OR_DIGIT.test(name)) return null
  return name
}

type NameParts = { firstName?: unknown; lastName?: unknown }

function part(value: unknown): string {
  return typeof value === 'string' ? value.normalize('NFC').replace(/\s+/gu, ' ').trim() : ''
}

/** `firstName lastName`, or the one that exists. Empty when neither does. */
export function personDisplayName(person: NameParts | null | undefined): string {
  return [part(person?.firstName), part(person?.lastName)].filter(Boolean).join(' ')
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function firstGrapheme(value: string): string {
  for (const { segment } of graphemes.segment(value)) return segment
  return ''
}

/** First letter of each name, upper-cased by grapheme (never half of a surrogate pair); `?` when empty. */
export function personInitials(person: NameParts | null | undefined, fallback = ''): string {
  const initials = [part(person?.firstName), part(person?.lastName)]
    .map(firstGrapheme)
    .join('')
    .toLocaleUpperCase()
  return initials || firstGrapheme(fallback.trim()).toLocaleUpperCase() || '?'
}
