// Drafts of an earlier version sat in this tab's sessionStorage. Nothing reads them now, so they are dropped at sign-in and sign-out.
const LEGACY_KEY = "entity-drafts";

export function dropLegacyDraftStorage(): void {
  try {
    sessionStorage.removeItem(LEGACY_KEY);
  } catch {
    // Storage can be blocked; there is nothing left to protect then.
  }
}
