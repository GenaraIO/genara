import { ParameterLocation } from "@genara-io/sdk-spec";
import { hasMessage, translate, type MessageKey } from "@/i18n";

export const parameterLocationLabel = (location: ParameterLocation): string =>
  translate("endpoint", `location.${location.toLowerCase()}` as MessageKey<"endpoint">);

export const PARAMETER_LOCATIONS = Object.values(ParameterLocation);

// The order the request column renders them in, path first because the route dictates it.
export const REQUEST_LOCATIONS: ParameterLocation[] = [
  ParameterLocation.Body,
  ParameterLocation.Query,
  ParameterLocation.Header,
  ParameterLocation.Form,
];

const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

export const carriesBody = (method: string): boolean =>
  BODY_METHODS.has(method.toUpperCase());

export const isParameterLocationAllowed = (
  method: string,
  location: ParameterLocation,
): boolean => {
  if (location === ParameterLocation.Body || location === ParameterLocation.Form) {
    return carriesBody(method);
  }
  return true;
};

export const parameterHintForMethod = (method: string): string => {
  const upper = method.toUpperCase();
  const known = `hint.${upper}`;
  if (hasMessage("endpoint", known)) return translate("endpoint", known as MessageKey<"endpoint">);
  return translate("endpoint", carriesBody(upper) ? "hint.withBody" : "hint.noBody", { method: upper });
};

export interface LocationState {
  meta?: string;
  lockedReason?: string;
}

// Body and form are the same slot on the wire, so declaring one locks the other.
export const locationState = (
  location: ParameterLocation,
  method: string,
  filled: Partial<Record<ParameterLocation, string>>,
): LocationState => {
  const upper = method.toUpperCase();

  if (location === ParameterLocation.Query || location === ParameterLocation.Header) {
    return {};
  }

  if (location === ParameterLocation.Body) {
    if (!carriesBody(upper)) {
      return {
        meta: translate("endpoint", "meta.oneType"),
        lockedReason: translate("endpoint", "meta.noBody", { method: upper }),
      };
    }
    if (filled[ParameterLocation.Form]) {
      return {
        meta: translate("endpoint", "meta.formSet"),
        lockedReason: translate("endpoint", "meta.removeForm"),
      };
    }
    return { meta: translate("endpoint", "meta.oneType") };
  }

  if (!carriesBody(upper)) {
    return { meta: "multipart", lockedReason: translate("endpoint", "meta.noBodyNoForm") };
  }
  if (filled[ParameterLocation.Body]) {
    return {
      meta: translate("endpoint", "meta.bodySet"),
      lockedReason: translate("endpoint", "meta.removeBody"),
    };
  }
  return { meta: "multipart" };
};

export const parsePathParams = (path: string): string[] => {
  const matches = path.match(/:([A-Za-z0-9_]+)/g) ?? [];
  return [...new Set(matches.map((token) => token.slice(1)))];
};

export interface GluedPathParam {
  name: string;
  prefix: string;
}

// path-to-regexp 8: /api:slug matches /apiVALUE, never /api/VALUE.
export const gluedPathParams = (path: string): GluedPathParam[] => {
  const glued: GluedPathParam[] = [];
  const pattern = /:([A-Za-z0-9_]+)/g;
  let hit: RegExpExecArray | null;
  while ((hit = pattern.exec(path)) !== null) {
    const before = path[hit.index - 1];
    if (!before || !/[A-Za-z0-9_]/.test(before)) continue;
    const segmentStart = path.lastIndexOf("/", hit.index) + 1;
    glued.push({ name: hit[1], prefix: path.slice(segmentStart, hit.index) });
  }
  return glued;
};

export const toPascalCase = (value: string): string =>
  value
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join("");
