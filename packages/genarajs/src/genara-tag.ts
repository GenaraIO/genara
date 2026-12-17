// Class decorator to mark a class as a Genara generator
// It resets the genara context and invokes the instance `main()` method on construction.
import type { ComponentResult } from "./types/component-result";
import { genaraContext } from "./reverse-engineering/genara-context";
import { getUniqueGroupeName } from "./regex-group-name-generator";
import { dedent } from "./formatting/dedent";
import { excapeRegexString } from "./escape-regex-string";
import { getFormatableRegexString } from "./formatable-regex";
import type { ComponentResultBuilder } from "./types/component-result-builder";
export function genaraToString(value: any): string {
  if (typeof value === "function") {
    return value().toString();
  } else {
    return value.toString();
  }
}
export function genaraToRegex(value: any): string {
  if (typeof value === "function") {
    return value()?.regex?.source ?? excapeRegexString(value().toString());
  } else {
    return excapeRegexString(value.toString());
  }
}
function render(strings: TemplateStringsArray, ...values: any[]): string {
  return dedent(strings, ...values.map((v) => genaraToString(v)));
}

function renderRegex(
  strings: TemplateStringsArray,
  id: string,
  ...values: any[]
) {
  let regex = "";
  for (let i = 0; i < strings.length; i++) {
    regex += excapeRegexString(strings[i]!); // strings

    if (i < values.length) {
      regex += genaraToRegex(values[i]); // values
    }
  }
  regex = `(?<${id}>${dedent(regex)})`;
  regex = getFormatableRegexString(regex); // replace space tabs and line breaks with \s+
  return new RegExp(regex);
}
export function genaraTag(
  strings: TemplateStringsArray,
  ...values: (ComponentResultBuilder | any | ComponentResult)[]
): ComponentResultBuilder {
  const current = genaraContext.currentComponent();
  const rendered = render(strings, ...values);
  return () => {
    const id = getUniqueGroupeName(current?.id || "unknownComponent");

    const regex = renderRegex(strings, id, ...values);

    return {
      toString() {
        return rendered;
      },
      regex: regex,
      id,
    };
  };
}
