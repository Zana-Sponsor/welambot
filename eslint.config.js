import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'qa-report', 'node_modules', 'server/dist', 'server/node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    extends: [js.configs.recommended],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
  },
  // The API (server/) runs on Node.js.
  {
    files: ['server/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  // Runs inside MongoDB's shell, where `db` is the database.
  {
    files: ['server/deploy/mongo-init.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.node, db: 'readonly' } },
  },
)
