class RegexGroupNameGenerator {
  private counters: Record<string, number>;

  constructor() {
    this.counters = {};
  }

  public generate(name: string): string {
    if (!this.counters[name]) {
      this.counters[name] = 0;
    }
    return `${name}_${this.counters[name]++}`;
  }
}

const regexGroupNameGenerator = new RegexGroupNameGenerator();
export function getUniqueGroupeName(baseName: string): string {
  return regexGroupNameGenerator.generate(baseName);
}
