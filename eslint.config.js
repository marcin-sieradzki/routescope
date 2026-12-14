import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const layer = (name, message) => ({ regex: `(^|/)${name}(/|$)`, message })

const NO_ADAPTERS = layer('adapters', 'Only the Swap model imports the adapters (ADR 0005).')
const NO_MODEL = layer('model', 'Only the Flow imports the Swap model (ADR 0005).')
const NO_FLOW = layer('flow', 'Only the View imports the Flow (ADR 0005).')
const NO_VIEW = layer('view', 'Nothing imports the View but the entry point (ADR 0005).')

const restrict = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
})

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/view/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['scripts/**', 'api/**', 'capture/save*.ts', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  // Four layers, each importing only the one below (ADR 0005). src/main.tsx and src/wire.ts
  // wire them together and may import every layer.
  { files: ['src/adapters/**'], rules: restrict(NO_MODEL, NO_FLOW, NO_VIEW) },
  { files: ['src/model/**'], rules: restrict(NO_FLOW, NO_VIEW) },
  { files: ['src/flow/**'], rules: restrict(NO_ADAPTERS, NO_VIEW) },
  { files: ['src/view/**'], rules: restrict(NO_ADAPTERS, NO_MODEL) },
  {
    // The Swap model is pure: no fetch, timer, clock, storage or DOM (ADR 0005).
    files: ['src/model/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'fetch',
          'setTimeout',
          'setInterval',
          'Date',
          'performance',
          'window',
          'document',
          'localStorage',
        ].map((name) => ({ name, message: 'The Swap model is pure (ADR 0005).' })),
      ],
    },
  },
)
