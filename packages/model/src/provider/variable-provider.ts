import type { ProjectSpecification, Variable } from "@/types/index.js";

// 1. findByVariables no not needed
// 2. findByDataTypes no not needed
// 3. findByEndpoints no not needed
// 4. findByEvents no not needed
// 4. findByProcesses no not needed
// 5. findByServices yes

// Variable provider for managing global variables within projects
export class VariableProvider {
  project!: ProjectSpecification;
  constructor(project: ProjectSpecification) {
    this.project = project;
  }
  // List all global variables for a project
  list(): Record<string, Variable> {
    return this.project.variables ?? {};
  }

  // Get a specific variable
  get(variableName: string): Variable {
    var variable = this.project.variables[variableName];
    if (!variable)
      throw new Error(
        `Variable with name ${variableName} not found in project`,
      );
    return variable;
  }

  // Set a variable
  set(variable: Variable): void {
    this.project.variables[variable.name] = variable;
  }

  // Add a new variable
  add(variable: Variable): string {
    this.set(variable);
    return variable.name;
  }

  // Delete a variable
  delete(variableName: string): boolean {
    if (this.project.variables[variableName]) {
      delete this.project.variables[variableName];
      return true;
    }
    return false;
  }

  // Check if variable exists
  exists(variableName: string): boolean {
    return variableName in this.list();
  }

  // Find variables by name (partial match)
  findByName(searchTerm: string): Record<string, Variable> {
    const variables = this.list();
    const filtered: Record<string, Variable> = {};

    for (const [name, variable] of Object.entries(variables)) {
      if (name.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[name] = variable;
      }
    }

    return filtered;
  }

  // Get variable count
  count(): number {
    return Object.keys(this.list()).length;
  }

  // Get variables with names matching pattern
  findByPattern(pattern: RegExp): Record<string, Variable> {
    const variables = this.list();
    const filtered: Record<string, Variable> = {};

    for (const [name, variable] of Object.entries(variables)) {
      if (pattern.test(variable.name)) {
        filtered[name] = variable;
      }
    }

    return filtered;
  }

  findByService(serviceId: string): Record<string, Variable> {
    const filtered: Record<string, Variable> = {};

    for (const association of Object.values(
      this.project.variableServiceAssociations,
    )) {
      if (association.serviceId !== serviceId) continue;
      const variable = this.get(association.variableId);
      filtered[variable.name] =
        association.overrideValue === undefined
          ? variable
          : { ...variable, value: association.overrideValue };
    }
    return filtered;
  }
}
