function normalizePath(path: string): string {
  const normalized = path.replace(/\/+$/, '')
  return normalized || '/'
}

function pathSegments(path: string): string[] {
  return normalizePath(path).split('/').filter(Boolean)
}

function segmentMatches(pattern: string, value: string, sensitive: boolean): boolean {
  const parameterStart = pattern.indexOf(':')
  if (parameterStart < 0) {
    return sensitive ? pattern === value : pattern.toLowerCase() === value.toLowerCase()
  }

  const prefix = pattern.slice(0, parameterStart)
  const parameterAndSuffix = pattern.slice(parameterStart + 1)
  const parameterName = /^[A-Za-z0-9_]+/.exec(parameterAndSuffix)?.[0]
  if (!parameterName) return false

  const suffix = parameterAndSuffix.slice(parameterName.length).replace(/[?*+]$/, '')
  const compare = (left: string, right: string) =>
    sensitive ? left === right : left.toLowerCase() === right.toLowerCase()
  const valueSuffix = suffix ? value.slice(-suffix.length) : ''
  return (
    value.length > prefix.length + suffix.length &&
    compare(value.slice(0, prefix.length), prefix) &&
    compare(valueSuffix, suffix)
  )
}

function matchesReservedPath(
  patternPath: string,
  reservedPath: string,
  options: { exact: boolean; sensitive: boolean; strict: boolean }
): boolean {
  if (
    options.strict &&
    normalizePath(patternPath) !== patternPath &&
    normalizePath(patternPath) === normalizePath(reservedPath) &&
    normalizePath(reservedPath) === reservedPath
  ) {
    return false
  }

  const pattern = pathSegments(patternPath)
  const reserved = pathSegments(reservedPath)
  let patternIndex = 0
  let reservedIndex = 0

  while (patternIndex < pattern.length) {
    const segment = pattern[patternIndex]
    if (segment === undefined) return false

    if (segment.startsWith('*')) {
      return patternIndex === pattern.length - 1 && reservedIndex < reserved.length
    }

    const optional = segment.startsWith(':') && segment.endsWith('?')
    const variadic = segment.startsWith(':') && (segment.endsWith('*') || segment.endsWith('+'))
    if (variadic) {
      return !segment.endsWith('+') || reservedIndex < reserved.length
    }

    if (reservedIndex >= reserved.length) {
      if (optional) {
        patternIndex += 1
        continue
      }
      return false
    }

    const reservedSegment = reserved[reservedIndex]
    if (
      reservedSegment === undefined ||
      !segmentMatches(optional ? segment.slice(0, -1) : segment, reservedSegment, options.sensitive)
    ) {
      return false
    }

    patternIndex += 1
    reservedIndex += 1
  }

  return options.exact ? reservedIndex === reserved.length : true
}

export function findAdminViewRouteConflict(
  views: Record<string, unknown>,
  reservedPaths: readonly string[]
): string | undefined {
  for (const view of Object.values(views)) {
    const path = typeof view === 'object' && view !== null && 'path' in view ? view.path : null
    if (typeof path !== 'string') continue

    const options = {
      exact: typeof view === 'object' && view !== null && 'exact' in view && view.exact === true,
      sensitive:
        typeof view === 'object' && view !== null && 'sensitive' in view && view.sensitive === true,
      strict: typeof view === 'object' && view !== null && 'strict' in view && view.strict === true,
    }
    if (reservedPaths.some((reservedPath) => matchesReservedPath(path, reservedPath, options))) {
      return path
    }
  }

  return undefined
}
