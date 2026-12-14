'use client'

/** Pure presentation of session rows: dates and the device icon. */

export function formatDate(iso: string, locale?: string): string {
  const date = new Date(iso)
  if (!iso || Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export function formatRelative(iso: string, locale: string): string {
  const timestamp = new Date(iso).getTime()
  if (!iso || !Number.isFinite(timestamp)) return '—'
  const seconds = Math.round((timestamp - Date.now()) / 1000)
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ]
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  }
  return relative.format(seconds, 'second')
}

/** Icon for the coarse device class of a session (`Desktop`, `Mobile`, `Tablet`; anything else is unknown). */
export function DeviceIcon({ device }: { device: string }) {
  const mobile = device === 'Mobile' || device === 'Tablet'
  const unknown = device !== 'Mobile' && device !== 'Tablet' && device !== 'Desktop'
  return (
    <span aria-hidden='true' className='access-session-row__icon'>
      {unknown ? (
        <svg fill='none' height='20' viewBox='0 0 24 24' width='20'>
          <circle cx='12' cy='12' r='8.5' stroke='currentColor' strokeWidth='1.6' />
          <path
            d='M9.7 9.2a2.4 2.4 0 1 1 4.1 1.7c-.9.8-1.8 1.2-1.8 2.6m0 2.1v.1'
            stroke='currentColor'
            strokeLinecap='round'
            strokeWidth='1.6'
          />
        </svg>
      ) : mobile ? (
        <svg fill='none' height='20' viewBox='0 0 24 24' width='20'>
          <rect
            height='17'
            rx='2.5'
            stroke='currentColor'
            strokeWidth='1.6'
            width='11'
            x='6.5'
            y='3.5'
          />
          <path d='M10 17.5h4' stroke='currentColor' strokeLinecap='round' strokeWidth='1.5' />
        </svg>
      ) : (
        <svg fill='none' height='20' viewBox='0 0 24 24' width='20'>
          <rect
            height='12'
            rx='1.5'
            stroke='currentColor'
            strokeWidth='1.6'
            width='18'
            x='3'
            y='4'
          />
          <path d='M8 20h8m-4-4v4' stroke='currentColor' strokeLinecap='round' strokeWidth='1.6' />
        </svg>
      )}
    </span>
  )
}
