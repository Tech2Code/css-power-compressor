import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'node_modules/**', '.vscode-test/**', 'tests/fixtures/workspace/**', 'tests/fixtures/audit/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['media/panel.js'],
    languageOptions: { globals: { acquireVsCodeApi: 'readonly', document: 'readonly', window: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly' } },
  },
  {
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      eqeqeq: 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
  { files: ['tests/perf/**'], rules: { 'no-console': 'off' } },
);
