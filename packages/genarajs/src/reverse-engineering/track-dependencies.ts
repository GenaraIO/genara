import { createTrackedProps } from "./tracked-props";
import { AccessPath } from "./access-path";

// The proxy is passed as the one props argument, not spread: a Proxy is not iterable.
export function trackDependencies(func: any): AccessPath[] {
  const accessed: AccessPath[] = [];
  func(createTrackedProps([], accessed));
  return accessed;
}
