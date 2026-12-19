import { definePlugin } from '@genara-io/plugin-sdk';

// A language plugin writes nothing: its manifest is the part every framework of the language shares.
export default definePlugin({
  async apply() {},
});
