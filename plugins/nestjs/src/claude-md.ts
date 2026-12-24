/**
 * CLAUDE.md, portiert aus dem eingefrorenen Template (2026-08-26).
 *
 * Inhalt ist der gemessene Template-Render, nicht abgetippt: 7534 Bytes, sha1
 * 036a45bcdf4cbb446c2971620f8e1c49bd05ce6e. Der Paritaetstest in code-generator-service vergleicht diese
 * Datei byteweise gegen den Template-Render -- ein Zeichen Unterschied macht ihn rot
 * (gegengeprueft an nest-cli.json).
 */
export const CLAUDE_MD = `# Development Rules

These rules apply to every service in this project. The file is generated from the service template and is meant to stay **identical** in all of them — extend it in one place and copy it, rather than letting each service drift into its own dialect.

## Comments

**Rule:** Comments are the exception, not the norm. The default is **no comment** — readable names and clear structure replace it.

Write a comment only when it explains something **not visible** in the code:

- **Why, not what:** A non-obvious reason for a decision (e.g. why a TLS object is passed via getter instead of as a buffer).
- **Pitfalls:** An ordering or timing dependency that breaks when someone restructures the code (e.g. route registration order in a module).
- **Workarounds:** A detour forced by a bug or an external constraint (Prisma, Nest, a third-party provider).

Then the following applies:

- **One line.** Two if it genuinely cannot be said shorter. No block comments, no ASCII dividers, no paragraphs with reasoning — that belongs in the commit message or in a document in the repo root.
- **No file header** summarising a file's architecture, pipeline or env variables.
- **No JSDoc duty.** JSDoc only on exported helpers whose meaning the name does not carry — not on every service method, not on every DTO field.
- **No commented-out code.** Code that is no longer needed gets deleted; the history lives in git.
- **Language:** Comments and error messages are always **English**, even when the conversation is in another language.

\`\`\`ts
/* ✅ Correct */
// Getters, not a fixed buffer: the certificate rotates and the client re-reads this on every reconnect.

/* ❌ Wrong */
// ─────────────────────────────────────────────────────────────
// Token exchange (RFC 8693).
//
// Two identities meet here: the subject is the human, represented by the
// session id we treat as an opaque access token, while the actor is the
// calling service, which authenticates with client_id/client_secret ...
// ─────────────────────────────────────────────────────────────

/* ❌ Wrong — only says what the code already says */
// All versions of one entity, newest first.
async function listVersions() { ... }
\`\`\`

Shorten existing overlong comments whenever you touch a file. \`TODO:\` stays allowed, but on one line as well.

## Structure & Size

**Rule:** One folder per entity, not scattered across technical layers. Controller, service, DTOs and module-specific helpers of an entity live in **one** module folder:

\`\`\`
src/<entity>/
├── <entity>.module.ts
├── <entity>.controller.ts
├── <entity>.service.ts
└── dto/
    └── <use-case>.dto.ts
\`\`\`

- **Keep the controller thin:** Routing, DTO validation, response mapping. Business logic belongs in the service.
- **Deliberately central:** \`src/pipes\`, \`src/filters\`, \`src/utils\`, \`src/decorators\`, \`src/prisma.service.ts\` — cross-cutting infrastructure, not an entity folder.
- **Service-to-service calls** go through a dedicated HTTP client per counterpart (\`src/api/<service>.ts\`), never via \`fetch\` in the middle of business logic.
- **Split large functions:** When a function or method becomes hard to follow, break it into named helpers instead of commenting it.
- **Iterative, not recursive:** Solve traversals (spec/AST/tree structures) with a loop and an explicit stack, not recursively — far easier to debug.

## Error Responses & Validation

**Rule:** Request validation happens at the edge, in the DTO — never in the business logic. Which validator expresses it is a project decision (class-validator by default, zod via the template's strategy plugin); that every request is validated before it reaches a service method is not. Errors leave the service exclusively in one uniform shape, produced by a single global exception filter.

- **\`code\` is the interface, not the text.** Codes are UPPER_SNAKE (\`ERR_ENTITY_NOT_FOUND\`, \`INVALID_CHARACTERS\`) and live in one place (\`src/utils/errorMessages.ts\`). The frontend owns the wording — no prose text in the response.
- **Two audiences, two forms.** The form of the thrown string decides whether the caller ever sees it, and the exception filter enforces it:
  - **For the client → a code from the error enum.** UPPER_SNAKE, deliberately coarse. Never invent the string inline: a code that does not exist yet gets added to the enum **in the same change**. Tests assert against the enum member, not against its value.
  - **For us → a plain sentence.** \`throw new UnauthorizedException('token rejected: bundle has no matching kid')\`. The filter recognises it as prose, logs it and replaces it with a generic code (\`ERR_UNAUTHORIZED\`, \`ERR_INTERNAL\`) in the response. This is the default for anything an attacker could learn from.
- **Which check failed is an oracle.** Auth, token, guard and crypto failures collapse to **one** code for the caller — never \`ERR_TOKEN_BAD_SIGNATURE\` vs. \`ERR_TOKEN_EXPIRED\` vs. \`ERR_ACTOR_NOT_ALLOWED\`. Same for infrastructure state (a key store unreachable, a provider unconfigured, a credential missing on disk): a sentence in the log, a generic code in the response. Codes stay client-visible only where the wording is genuinely for the user and reveals nothing: \`ERR_INVALID_EMAIL_OR_PASSWORD\` (already generic on purpose), \`ERR_ENTITY_NOT_FOUND\`, validation codes.
- **Return field-level errors field-level:** Validation problems belong in the response as \`details\` entries carrying the field name, so the frontend can show them inline on the field. A field error that only goes out as a global message inevitably becomes a toast in the frontend — which is wrong.
- **No internals leaking out:** Unexpected errors collapse into a generic code (DB details, stack traces and connection strings stay in the log).
- **Input sanitisation:** Identifiers (names, slugs) hard-block invisible and control characters, free text gets sanitised. New DTO fields deliberately pick one of the two — never an unconstrained string.

## Keep Seed Data in Sync

**Rule:** Every structural change to the data model is reflected in \`prisma/seed.ts\` with realistic mock data **in the same commit**. A migration without a seed update is incomplete.

This covers:

- **New entity / new Prisma model** → at least one meaningful example record.
- **New field / new property** → filled on all existing seed records, not just the first one. Optional fields filled at least once and left empty at least once, so both cases are visible in the frontend.
- **New enum value / new predefined type** → added to the seed as reference data.
- **Renames/removals** → adjust the seed accordingly, leave no dead fields behind.

Where the services of a project reference each other, their seeds are linked through **fixed, shared IDs** rather than generated ones. When such data is extended, the seeds of the services involved must stay **consistent**, otherwise the frontend shows records without a counterpart.

Choose seed data so the affected UI is **fully clickable** with it — mock data is the foundation of frontend development, not an afterthought.

Exception: Services that hold runtime data only deliberately have no seed. Once persistent reference data appears there, a \`prisma/seed.ts\` gets added.`;


/** The rules for the layout with a folder per resource: one module registers them all and the DTOs lie together. */
export const RESOURCES_CLAUDE_MD = CLAUDE_MD.replace(
  `Controller, service, DTOs and module-specific helpers of an entity live in **one** module folder:`,
  `Controller, service and helpers of an entity live in **one** folder:`,
).replace(
  `├── <entity>.module.ts
├── <entity>.controller.ts
├── <entity>.service.ts
└── dto/
    └── <use-case>.dto.ts
`,
  `├── <entity>.controller.ts
└── <entity>.service.ts
`,
).replace('- **Deliberately central:** `src/pipes`', '- **One module:** `src/app.module.ts` registers every controller and service, so a service takes another one in its constructor.\n- **Deliberately central:** `src/dto`, `src/pipes`');
