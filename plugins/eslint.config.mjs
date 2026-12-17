import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

// One config for the whole catalog: a plugin is a small package, and 21 copies of the same rules
// would drift the way the SDK versions did.
export default tseslint.config(
  eslint.configs.recommended,
  tseslint.configs.recommended,
  { ignores: ['**/node_modules/', '**/dist/', '**/coverage/'] },
  {
    files: ['**/*.test.ts'],
    rules: {
      // bun test does not await a returned thenable, so a one-expression arrow body silently
      // passes: the assertion is still pending when the test is already green.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name=/^(it|test|fit|xit)$/] > ArrowFunctionExpression:not([body.type='BlockStatement'])",
          message: 'bun test does not await a returned thenable: use async/await in the test body.',
        },
      ],
    },
  },
);
