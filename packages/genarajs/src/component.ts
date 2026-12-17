import { genaraContext } from "./reverse-engineering/genara-context";
import type { ComponentResultBuilder } from "./types/component-result-builder";

export const defineComponent =
  <A extends any[] = []>(
    name: string,
    render: (...args: A) => ComponentResultBuilder,
  ) =>
  (...args: A): ComponentResultBuilder => {
    genaraContext.componentBegin(name);
    const out = render(...args);
    genaraContext.componentEnd(out().id);
    return out;
  };
