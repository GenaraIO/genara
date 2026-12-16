import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      // The kernel passes plugin configs and spec objects through untyped seams on purpose.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  { ignores: ['node_modules/', 'dist/', 'coverage/'] },
  {
    // bun test does not await a returned thenable, only a real promise (measured 2026-08-25 on
    // bun 1.3.14; the docs cover async and done, nothing else). Supertest's `Test` is exactly
    // such a thenable, so `it('x', () => request(app).get('/y').expect(200))` never fires the
    // request and still reports green -- nine silent no-op tests stood in session-service that
    // way, one of them expecting 200 on a route that answers 404.
    // eslint-plugin-jest's no-test-return-statement does NOT cover this, it allows the concise
    // arrow explicitly -- hence the core rule with an AST selector. Measured: nine hits against
    // the state before the fix, zero across the fleet after it.
    files: ['**/*.spec.ts', '**/*.test.ts', 'test/**/*.ts', 'tests/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name=/^(it|test|fit|xit)$/] > ArrowFunctionExpression:not([body.type='BlockStatement'])",
          message:
            'bun test does not await a returned thenable: use async/await in the test body.',
        },
      ],
    },
  },
);
