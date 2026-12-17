import { GenaraContextEntryType } from "../types/context-type";

export class GenaraContext {
  globalStack: { type: GenaraContextEntryType; id: string }[] = [];
  componentStack: { type: GenaraContextEntryType; id: string }[] = [];
  constructor() {}

  componentBegin(id: string): void {
    const entry = {
      type: GenaraContextEntryType.COMPONENT_BEGIN,
      id,
    };
    this.globalStack.push(entry);
    this.componentStack.push(entry);
  }

  currentComponent():
    | {
        type: GenaraContextEntryType;
        id: string;
      }
    | undefined {
    return this.componentStack[this.componentStack.length - 1];
  }

  componentEnd(id: string): void {
    const entry = {
      type: GenaraContextEntryType.COMPONENT_END,
      id,
    };
    this.componentStack.pop();
    this.globalStack.push(entry);
  }

  propsModification(id: string): void {
    const entry = {
      type: GenaraContextEntryType.PROP_TRANSFORMED,
      id,
    };
    this.globalStack.push(entry);
  }

  contextReset(): void {
    this.componentStack = [];
    this.globalStack = [];
  }

  visualizeStack(): void {
    console.log("Current Context Stack:");
    console.log(
      this.globalStack.map((entry) => JSON.stringify(entry)).join("\n"),
    );
  }
}

export const genaraContext: GenaraContext = new GenaraContext();
