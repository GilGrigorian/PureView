import tseslint from 'typescript-eslint';

export default [
  { ignores: ['dist/**', '.cache/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,mjs}'],
    rules: { 'no-debugger': 'error', 'no-eval': 'error', 'no-implied-eval': 'error' },
  },
];
