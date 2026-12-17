export class AccessPath {
  path: (string | number)[];

  constructor(path: (string | number)[]) {
    this.path = path;
  }

  // Methode: AccessPath → String
  toString(): string {
    return this.path.map((p) => p.toString()).join(".");
  }

  apply(object: any): any {
    let out = { ...object };
    for (const i in this.path) {
      const ap = this.path[i]!;
      const value = out[ap];
      // null is also typeof "object" (ECMA-262 typeof table) -- without the null
      // check a null leaf was silently spread into {} instead of returned as-is
      // (F-LIB-05, gefixt 2026-09-07).
      if (typeof value === "object" && value !== null) out = { ...value };
      else return value;
    }

    return out;
  }
}
