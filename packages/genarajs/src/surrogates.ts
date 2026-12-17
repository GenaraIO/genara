import { AccessPath } from "./reverse-engineering/access-path";

function randomToken(key: string | number) {
  return `token_${key}_${Math.random().toString(36).slice(2, 8)}`;
}

export function buildSimpleSurrogate(accessed: AccessPath[]): any {
  const surrogate: any = {};

  for (const { path } of accessed) {
    let current = surrogate;

    for (const key of path) {
      // Own keys only: `in` would find Object.prototype for "toString" or "constructor".
      if (!Object.hasOwn(current, key)) {
        const surrogateKey = randomToken(key);
        current[key] = {
          toString() {
            return surrogateKey;
          },
        };
      }
      current = current[key];
    }
  }

  return surrogate;
}
