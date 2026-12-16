import type { Field, ProjectSpecification } from "@/types/index.js";

// Deterministic field ID generation for efficient map-based operations
const generateFieldId = (dataTypeId: string, fieldName: string): string => {
  return `field_${fieldName}_${dataTypeId}`;
};

// Field provider for managing fields within data types using deterministic IDs
export class FieldProvider {
  project!: ProjectSpecification;
  constructor(project: ProjectSpecification) {
    this.project = project;
  }
  // List fields for a specific data type (O(n) but filtered)
  findByDataTypeId(dataTypeId: string): Record<string, Field> {
    const fields = this.project.fields ?? {};
    const filtered: Record<string, Field> = {};
    for (const [id, field] of Object.entries(fields)) {
      if (field.parentDataTypeId === dataTypeId) {
        filtered[id] = field;
      }
    }

    return filtered;
  }

  // Get a specific field by id (O(1) lookup using deterministic ID)
  get(fieldId: string): Field {
    const field = this.project.fields?.[fieldId];

    if (!field) {
      throw new Error(`Field with id ${fieldId} not found in project`);
    }
    return field;
  }

  // Set/update a field (O(1) operation using deterministic ID)
  set(field: Field): void {
    const fieldId = generateFieldId(field.parentDataTypeId, field.name);

    this.project.fields[fieldId] = field;
  }

  // Add a new field to a data type (with uniqueness check)
  add(field: Field): string {
    const fieldId = generateFieldId(field.parentDataTypeId, field.name);

    // Check if field already exists (O(1) check)
    if (this.exists(field.parentDataTypeId, field.name)) {
      throw new Error(
        `Field with name ${field.name} already exists in data type ${field.parentDataTypeId}`,
      );
    }

    this.set(field);
    return fieldId;
  }

  // Delete a field (O(1) operation using deterministic ID)
  delete(dataTypeId: string, fieldName: string): boolean {
    const fieldId = generateFieldId(dataTypeId, fieldName);

    delete this.project.fields[fieldId];
    return true;
  }

  // Check if a field exists (O(1) lookup using deterministic ID)
  exists(dataTypeId: string, fieldName: string): boolean {
    const fieldId = generateFieldId(dataTypeId, fieldName);

    return fieldId in (this.project.fields ?? {});
  }

  // Check if field name is unique within a data type (O(1) check)
  isFieldNameUnique(dataTypeId: string, fieldName: string): boolean {
    return !this.exists(dataTypeId, fieldName);
  }

  // Get count of fields for a data type (O(n) operation - could be optimized with caching)
  count(dataTypeId: string): number {
    return Object.keys(this.findByDataTypeId(dataTypeId)).length;
  }

  // Delete field by ID (O(1) operation)
  deleteById(fieldId: string): boolean {
    if (!this.project.fields || !this.project.fields[fieldId]) {
      return false;
    }

    delete this.project.fields[fieldId];
    return true;
  }
}
