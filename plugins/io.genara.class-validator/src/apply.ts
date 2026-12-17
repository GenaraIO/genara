import { definePlugin } from '@genara-io/plugin-sdk';

// class-validator/class-transformer are already part of the base scaffold (the cookies decorator
// uses them); this program pins nothing extra — the manifest's declaration data is the payload.
export default definePlugin({
  async apply() {},
});
