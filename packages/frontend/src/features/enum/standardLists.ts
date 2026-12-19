import type { EnumKind } from "@core/schemas/enum";
import { formatLabel, formatMemberName } from "./paste";

export type StandardItem = { value: string; name: string; hint?: string };

export type StandardListId =
  | "countries"
  | "currencies"
  | "languages"
  | "timeZones"
  | "httpStatus"
  | "units"
  | "weekdays"
  | "months";

export type StandardList = {
  id: StandardListId;
  kind: EnumKind;
  source: string;
  /** A name the enum may take as it is: letters only, as the specification requires. */
  enumName: string;
  load: (locale: string) => StandardItem[];
};

// ISO 3166-1 alpha-2, the 249 assigned codes; the browser only names regions, it does not list them.
const COUNTRY_CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW";

// ISO 639-1, the two-letter language codes.
const LANGUAGE_CODES =
  "aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es " +
  "et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki " +
  "kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no " +
  "nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te " +
  "tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu";

// The IANA HTTP status code registry, RFC 9110 and its extensions, without unassigned and joke codes.
const HTTP_STATUS: [number, string][] = [
  [100, "Continue"],
  [101, "Switching Protocols"],
  [102, "Processing"],
  [103, "Early Hints"],
  [200, "OK"],
  [201, "Created"],
  [202, "Accepted"],
  [203, "Non-Authoritative Information"],
  [204, "No Content"],
  [205, "Reset Content"],
  [206, "Partial Content"],
  [207, "Multi-Status"],
  [208, "Already Reported"],
  [226, "IM Used"],
  [300, "Multiple Choices"],
  [301, "Moved Permanently"],
  [302, "Found"],
  [303, "See Other"],
  [304, "Not Modified"],
  [305, "Use Proxy"],
  [307, "Temporary Redirect"],
  [308, "Permanent Redirect"],
  [400, "Bad Request"],
  [401, "Unauthorized"],
  [402, "Payment Required"],
  [403, "Forbidden"],
  [404, "Not Found"],
  [405, "Method Not Allowed"],
  [406, "Not Acceptable"],
  [407, "Proxy Authentication Required"],
  [408, "Request Timeout"],
  [409, "Conflict"],
  [410, "Gone"],
  [411, "Length Required"],
  [412, "Precondition Failed"],
  [413, "Content Too Large"],
  [414, "URI Too Long"],
  [415, "Unsupported Media Type"],
  [416, "Range Not Satisfiable"],
  [417, "Expectation Failed"],
  [421, "Misdirected Request"],
  [422, "Unprocessable Content"],
  [423, "Locked"],
  [424, "Failed Dependency"],
  [425, "Too Early"],
  [426, "Upgrade Required"],
  [428, "Precondition Required"],
  [429, "Too Many Requests"],
  [431, "Request Header Fields Too Large"],
  [451, "Unavailable For Legal Reasons"],
  [500, "Internal Server Error"],
  [501, "Not Implemented"],
  [502, "Bad Gateway"],
  [503, "Service Unavailable"],
  [504, "Gateway Timeout"],
  [505, "HTTP Version Not Supported"],
  [506, "Variant Also Negotiates"],
  [507, "Insufficient Storage"],
  [508, "Loop Detected"],
  [510, "Not Extended"],
  [511, "Network Authentication Required"],
];

const WEEKDAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const MONTHS = [
  "JANUARY",
  "FEBRUARY",
  "MARCH",
  "APRIL",
  "MAY",
  "JUNE",
  "JULY",
  "AUGUST",
  "SEPTEMBER",
  "OCTOBER",
  "NOVEMBER",
  "DECEMBER",
];

// Slashes between the parts of a time zone id such as America/Argentina/Buenos_Aires.
const ZONE_SLASH = /\//g;
// Underscores inside a time zone city, standing for spaces.
const ZONE_UNDERSCORE = /_/g;

const splitCodes = (codes: string) => codes.split(" ");

// The label is English, since a member name allows no accents; the hint is the reader's language.
function nameWith(type: Intl.DisplayNamesType, locale: string) {
  const english = new Intl.DisplayNames(["en"], { type, fallback: "code" });
  const local =
    locale === "en" ? undefined : new Intl.DisplayNames([locale], { type, fallback: "code" });
  return (code: string): StandardItem => ({
    value: code,
    name: formatMemberName(english.of(code) ?? code),
    ...(local ? { hint: local.of(code) ?? code } : {}),
  });
}

const formatZoneName = (zone: string) =>
  formatMemberName(zone.replace(ZONE_UNDERSCORE, " ").replace(ZONE_SLASH, " - "));

// Dates from a fixed week (2024-01-01 was a Monday) and year, named in the reader's language.
const formatDatePart = (locale: string, part: "weekday" | "month", index: number) =>
  new Intl.DateTimeFormat(locale, { [part]: "long", timeZone: "UTC" }).format(
    part === "weekday" ? Date.UTC(2024, 0, 1 + index) : Date.UTC(2024, index, 1),
  );

const loadCalendar = (values: string[], part: "weekday" | "month") => (locale: string) =>
  values.map((value, index) => ({
    value,
    name: formatLabel(value),
    ...(locale === "en" ? {} : { hint: formatDatePart(locale, part, index) }),
  }));

const byName = (a: StandardItem, b: StandardItem) => a.name.localeCompare(b.name);

/** Two members may not share a name: a later twin keeps its code in brackets-free form. */
function keepNamesUnique(items: StandardItem[]): StandardItem[] {
  const seen = new Set<string>();
  return items.map((item) => {
    const name = seen.has(item.name) ? formatMemberName(`${item.name} ${item.value}`) : item.name;
    seen.add(name);
    return { ...item, name };
  });
}

export const STANDARD_LISTS: StandardList[] = [
  {
    id: "countries",
    kind: "string",
    source: "ISO 3166-1",
    enumName: "Country",
    load: (locale) => splitCodes(COUNTRY_CODES).map(nameWith("region", locale)).sort(byName),
  },
  {
    id: "currencies",
    kind: "string",
    source: "ISO 4217",
    enumName: "Currency",
    load: (locale) => Intl.supportedValuesOf("currency").map(nameWith("currency", locale)),
  },
  {
    id: "languages",
    kind: "string",
    source: "ISO 639-1",
    enumName: "Language",
    load: (locale) => {
      const named = nameWith("language", locale);
      // A browser with trimmed locale data has no name for rare languages; a bare code helps no one.
      return splitCodes(LANGUAGE_CODES)
        .map((code) => ({
          ...named(code),
          hint: new Intl.DisplayNames([code], { type: "language", fallback: "code" }).of(code),
        }))
        .filter((item) => item.name.toLowerCase() !== item.value)
        .sort(byName);
    },
  },
  {
    id: "timeZones",
    kind: "string",
    source: "IANA tz",
    enumName: "TimeZone",
    load: () =>
      Intl.supportedValuesOf("timeZone").map((zone) => ({
        value: zone,
        name: formatZoneName(zone),
      })),
  },
  {
    id: "httpStatus",
    kind: "number",
    source: "RFC 9110",
    enumName: "HttpStatus",
    load: () =>
      HTTP_STATUS.map(([code, reason]) => ({
        value: String(code),
        name: formatMemberName(reason),
      })),
  },
  {
    id: "units",
    kind: "string",
    source: "ECMA-402",
    enumName: "Unit",
    load: () =>
      Intl.supportedValuesOf("unit").map((unit) => ({ value: unit, name: formatLabel(unit) })),
  },
  {
    id: "weekdays",
    kind: "string",
    source: "ISO 8601",
    enumName: "Weekday",
    load: loadCalendar(WEEKDAYS, "weekday"),
  },
  {
    id: "months",
    kind: "string",
    source: "Gregorian",
    enumName: "Month",
    load: loadCalendar(MONTHS, "month"),
  },
];

/** The items of a list, with names made unique so the enum passes the specification. */
export const loadStandardItems = (list: StandardList, locale: string): StandardItem[] =>
  keepNamesUnique(list.load(locale));
