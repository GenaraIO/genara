/** tsconfig.build.json: the build leaves out tests of both spellings, so none runs a second time out of dist/. */
export const TSCONFIG_BUILD_JSON = `{
  "extends": "./tsconfig.json",
  "exclude": ["node_modules", "test", "dist", "**/*spec.ts", "**/*.test.ts"]
}`;
