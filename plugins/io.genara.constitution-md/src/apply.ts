import { definePlugin } from '@genara-io/plugin-sdk';

export const CONSTITUTION_PATH = 'CONSTITUTION.md';

export const CONSTITUTION = `# Constitution

The principles below are non-negotiable for this project. Every plan, review and change is
measured against them. Generated once by \`io.genara.constitution-md\`; from now on this file is
yours — edit it, Genara will not touch it again.

## Core principles

### I. The specification is the source of truth

Structure, endpoints and data types change in the specification first, then get regenerated.
A hand edit to a generated file is made knowingly and at your own risk.

### II. Generated and hand-written code stay apart

Code you own lives where no plugin writes. If a generated file must be extended, extend it
through the seam it offers, not by rewriting it.

### III. Every change is tested

A change without a test is not done. A failing gate is not overruled by reading the output —
green means exit code 0.

### IV. Secure by default

No secret in the repository. Authentication, authorization and network policy are never
weakened to make something work; an exception is written down with its reason.

### V. Simplicity

Prefer what already exists over what you would build. Every added dependency, layer or
configuration knob has to justify its cost.

## Constraints

<!-- Technology, performance or compliance constraints that bind this project. -->

## Workflow

<!-- How changes are proposed, reviewed and released; which checks gate a merge. -->

## Governance

This constitution takes precedence over other conventions. Amending it needs a written reason
and a version bump below; reviews check changes against it.

**Version**: 1.0.0 | **Ratified**: <!-- YYYY-MM-DD --> | **Last amended**: <!-- YYYY-MM-DD -->
`;

export default definePlugin({
  async apply(ctx) {
    await ctx.workspace.write(CONSTITUTION_PATH, CONSTITUTION);
  },
});
