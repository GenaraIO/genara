// The data state the dev switch forces onto every service call; "real" leaves the services alone.
export type MockScenario = "filled" | "inuse" | "empty" | "loading" | "error";
export type DataSource = "real" | MockScenario;

export const DATA_SOURCES: { value: DataSource; label: string }[] = [
  { value: "real", label: "Real data" },
  { value: "filled", label: "Mock data" },
  { value: "inuse", label: "In use" },
  { value: "empty", label: "Empty" },
  { value: "loading", label: "Loading" },
  { value: "error", label: "Error" },
];

export const MOCK_SCENARIO_KEY = "genara-mock-scenario";

// The project the mock server knows; project routes open on it while a mock state is on.
export const MOCK_PROJECT_REF = "john/e-commerce-backend";
// Added by the in-browser mock on first use; the atlas links the tool detail route to it.
export const MOCK_SAMPLE_TOOL = "Stripe";

const isScenario = (value: unknown): value is MockScenario =>
  value === "filled" || value === "inuse" || value === "empty" || value === "loading" || value === "error";

export function readMockScenario(): MockScenario | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(MOCK_SCENARIO_KEY);
    return isScenario(value) ? value : null;
  } catch {
    return null;
  }
}

// The component gallery draws every feature from the mock, whatever the dock says.
export const GALLERY_PATH = "/components";

let galleryOpen = false;

// Set while the gallery is mounted: a shown page may rewrite the address, the data must stay mocked.
export function setGalleryOpen(open: boolean) {
  galleryOpen = open;
}

// The state a service call gets in dev: the dock's choice, or "filled" on the gallery, else none.
export function readDevScenario(): MockScenario | null {
  const chosen = readMockScenario();
  if (chosen) return chosen;
  if (typeof window === "undefined") return null;
  return galleryOpen || window.location.pathname === GALLERY_PATH ? "filled" : null;
}

export function writeDataSource(source: DataSource) {
  try {
    if (source === "real") window.localStorage.removeItem(MOCK_SCENARIO_KEY);
    else window.localStorage.setItem(MOCK_SCENARIO_KEY, source);
  } catch {
    return;
  }
  window.location.reload();
}
