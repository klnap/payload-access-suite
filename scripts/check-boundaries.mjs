import { cruise } from 'dependency-cruiser'
import config from '../dependency-cruiser.config.mjs'

const { output, exitCode } = await cruise(['src'], {
  ...config.options,
  ruleSet: config,
  validate: true,
  outputType: 'json',
})
const { modules, summary } = JSON.parse(output)
for (const { rule, from, to } of summary.violations) {
  console.error(`${rule.severity} ${rule.name}: ${from} → ${to}`)
}

const featureOf = (path) => /^src\/modules\/([^/]+)\//.exec(path)?.[1]
const features = new Map()
for (const { source, dependencies } of modules) {
  const from = featureOf(source)
  if (!from) continue
  if (!features.has(from)) features.set(from, new Map())
  for (const dependency of dependencies) {
    if (dependency.couldNotResolve || dependency.dependencyTypes.includes('type-only')) continue
    const to = featureOf(dependency.resolved)
    if (to && to !== from) features.get(from).set(to, `${source} → ${dependency.resolved}`)
  }
}

const active = new Set()
const visited = new Set()
function visit(feature, trail) {
  if (active.has(feature)) return [...trail.slice(trail.indexOf(feature)), feature]
  if (visited.has(feature)) return
  active.add(feature)
  for (const target of features.get(feature)?.keys() ?? []) {
    const cycle = visit(target, [...trail, feature])
    if (cycle) return cycle
  }
  active.delete(feature)
  visited.add(feature)
}

for (const feature of features.keys()) {
  const cycle = visit(feature, [])
  if (cycle) {
    const edges = cycle.slice(1).map((to, i) => features.get(cycle[i]).get(to))
    console.error(
      `error no-circular-feature-dependencies: ${cycle.join(' → ')}\n${edges.join('\n')}`
    )
    process.exit(1)
  }
}
if (exitCode !== 0 || summary.advisedExitCode !== 0) {
  process.exit(exitCode || summary.advisedExitCode || 1)
}
console.log(
  `no dependency violations found (${summary.totalCruised} modules, ${summary.totalDependenciesCruised} dependencies); no executable feature cycles`
)
