// get-Falle braucht den else-Zweig: ohne ihn liefert ein zweiter Zugriff auf denselben
// Pfad undefined statt des gecachten Kind-Proxys (F-LIB-05, gefixt 2026-09-07).
import { AccessPath } from "./access-path";

// === Hilfsfunktion: Proxy zum Tracken von Zugriffen ===
export function createTrackedProps(
  path: (string | number)[] = [],
  accessed: AccessPath[] = [],
): any {
  return new Proxy(
    {
      toString() {
        //genaraContext.propsAccessed(new AccessPath(path));
        return `proxy_${path.join("_")}`;
      },
    },
    {
      get(target: any, prop) {
        if (typeof prop !== "string") {
          return target[prop];
        }

        if (!(prop in target)) {
          const newPath = [...path, /^\d+$/.test(prop) ? Number(prop) : prop];

          target[prop] = createTrackedProps(newPath, accessed);
          accessed.push(new AccessPath(newPath));
          return target[prop];
        }

        return target[prop];
      },
    },
  );
}
