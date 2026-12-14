/** @type {import('dependency-cruiser').IConfiguration} */
const config = {
  forbidden: [
    {
      name: 'no-circular-runtime-dependencies',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-unresolved-internal-dependencies',
      severity: 'error',
      from: { path: '^src/' },
      to: { couldNotResolve: true },
    },
    {
      name: 'core-no-framework-or-feature-dependencies',
      severity: 'error',
      from: { path: '^src/core/' },
      to: { path: '^src/(admin|better-auth|database|exports|modules|payload|plugin|shared)/' },
    },
    {
      name: 'shared-no-feature-or-composition-dependencies',
      severity: 'error',
      from: { path: '^src/shared/' },
      to: {
        path: '^src/(admin|better-auth|database|modules|payload|plugin)/',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'modules-no-plugin-runtime-dependencies',
      severity: 'error',
      from: { path: '^src/modules/' },
      to: {
        path: '^src/plugin/',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'modules-use-cross-feature-contracts',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/' },
      to: {
        path: '^src/modules/([^/]+)/',
        pathNot: [
          '^src/modules/$1/',
          '^src/modules/[^/]+/index\\.ts$',
          '^src/modules/[^/]+/ui/index\\.ts$',
        ],
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'production-does-not-import-package-exports',
      severity: 'error',
      from: { path: '^src/(admin|better-auth|cli|core|database|modules|payload|plugin|shared)/' },
      to: { path: '^src/exports/' },
    },
    {
      name: 'production-does-not-import-tests-or-fixtures',
      severity: 'error',
      from: { path: '^src/' },
      to: { path: '(^|/)(tests?|__tests__)/|\\.(?:test|spec)(?:\\.|$)' },
    },
  ],
  options: {
    // Resolve the private #accessSuite/* alias by the same TS paths used by source typechecking.
    tsConfig: { fileName: 'tsconfig.json' },
    exclude: { path: '\\.(?:test|spec)\\.tsx?$' },
    parser: 'swc',
    doNotFollow: { path: 'node_modules' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
}

export default config
