// 1. findByVariables no not needed
// 2. findByDataTypes yes
// 3. findByEndpoints yes
// 4. findByEvents no not needed
// 4. findByProcesses yes
// 5. findByServices yes

import {
  ParameterLocation,
  parameterLocationFields,
  type DataType,
  type Endpoint,
  type Event,
  type ParameterDataTypeField,
  type ProjectSpecification,
} from "@/types/index.js";
import { EndpointProvider } from "./endpoint-provider.js";
import { EventProvider } from "./event-provider.js";
import { ProcessProvider } from "./process-provider.js";

// DataType provider for managing data types within projects
export class DataTypeProvider {
  project!: ProjectSpecification;
  endpointProvider!: EndpointProvider;
  processProvider!: ProcessProvider;
  eventProvider!: EventProvider;
  constructor(
    project: ProjectSpecification,
    endpointProvider: EndpointProvider,
    processProvider: ProcessProvider,
    eventProvider: EventProvider,
  ) {
    this.processProvider = processProvider;
    this.project = project;
    this.endpointProvider = endpointProvider;
    this.eventProvider = eventProvider;
  }
  // List all data types for a project
  list(): Record<string, DataType> {
    return this.project.dataTypes ?? {};
  }

  // Get a specific data type
  get(dataTypeId: string): DataType {
    const type = this.project.dataTypes[dataTypeId];
    if (!type)
      throw new Error(`Data type with ID ${dataTypeId} not found in project`);
    return type;
  }

  // Set a data type
  set(dataTypeId: string, dataType: DataType): void {
    this.project.dataTypes[dataTypeId] = dataType;
  }

  // Add a new data type with auto-generated ID
  add(dataType: DataType, dataTypeId: string): string {
    if (this.exists(dataTypeId))
      throw new Error(
        `Data type with ID ${dataTypeId} already exists in project`,
      );
    this.set(dataTypeId, dataType);
    return dataTypeId;
  }

  // Delete a data type
  delete(dataTypeId: string): void {
    // Check for references in other data types and prevent deletion if found
    if (!this.canDelete(dataTypeId).canDelete) {
      throw new Error(
        `Cannot delete data type ${dataTypeId} in project: it is referenced by other entities.`,
      );
    }

    delete this.project.dataTypes[dataTypeId];
  }

  // Check if data type can be safely deleted (no references)
  canDelete(dataTypeId: string): {
    canDelete: boolean;
    dataTypeRefs: Record<string, DataType>;
    endpointRefs: Record<string, Endpoint>; // endpointId -> endpointName
    eventRefs: Record<string, Event>; // eventId -> eventName
    message?: string;
  } {
    const dataType = this.get(dataTypeId);
    if (dataType.isPredefined)
      return {
        canDelete: false,
        dataTypeRefs: {},
        endpointRefs: {},
        eventRefs: {},
        message: "You cannot delete predefined data types.",
      };

    const dtReferences = this.findDataTypeByDataType(dataTypeId);
    const eventReferences = this.eventProvider.findByDatatype(dataTypeId);

    const endpointReferences = this.endpointProvider.findByDataType(dataTypeId);
    const reference_count =
      Object.keys(dtReferences).length +
      Object.keys(eventReferences).length +
      Object.keys(endpointReferences).length;
    if (reference_count > 0) {
      return {
        canDelete: false,
        dataTypeRefs: dtReferences,
        eventRefs: eventReferences,
        endpointRefs: endpointReferences,
        message: `Referenced by ${reference_count} other data type(s).`,
      };
    }

    return {
      canDelete: true,
      dataTypeRefs: {},
      eventRefs: {},
      endpointRefs: {},
    };
  }

  // Find data types by name (partial match)
  findByName(searchTerm: string): Record<string, DataType> {
    const dataTypes = this.list();
    const filtered: Record<string, DataType> = {};

    for (const [id, dataType] of Object.entries(dataTypes)) {
      if (dataType.name.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[id] = dataType;
      }
    }

    return filtered;
  }

  // Get predefined data types only
  findPredefined(): Record<string, DataType> {
    const dataTypes = this.list();
    const filtered: Record<string, DataType> = {};

    for (const [id, dataType] of Object.entries(dataTypes)) {
      if (dataType.isPredefined) {
        filtered[id] = dataType;
      }
    }

    return filtered;
  }

  // Get non-predefined (custom) data types only
  findComplex(): Record<string, DataType> {
    const dataTypes = this.list();
    const filtered: Record<string, DataType> = {};

    for (const [id, dataType] of Object.entries(dataTypes)) {
      if (!dataType.isPredefined) {
        filtered[id] = dataType;
      }
    }

    return filtered;
  }
  exists(dataTypeId: string): boolean {
    return dataTypeId in this.list();
  }
  // Get data type count
  count(): number {
    return Object.keys(this.list()).length;
  }

  findDataTypeByDataType(dataTypeId: string): Record<string, DataType> {
    let filtered: Record<string, DataType> = {};

    for (const field of Object.values(this.project.fields)) {
      if (field.dataTypeId === dataTypeId) {
        filtered[field.parentDataTypeId] = this.get(field.parentDataTypeId);
      }
    }
    filtered = {
      ...filtered,
      ...this.findBaseDataTypesByDataType(dataTypeId),
      ...this.findDerivedDataTypesByDataType(dataTypeId),
    };

    return filtered;
  }
  addDerivation(dataTypeId: string, baseDataTypeId: string): void {
    // Check for circular derivation before adding
    if (this.findCircularDerivation(dataTypeId, baseDataTypeId)) {
      throw new Error(
        `Cannot add derivation: would create circular dependency between ${dataTypeId} and ${baseDataTypeId}`,
      );
    }

    const derivationId = generateDerivationId(dataTypeId, baseDataTypeId);
    this.project.derivations[derivationId] = {
      id: derivationId,
      dataTypeId,
      baseDataTypeId,
    };
  }
  // Terminierung kommt aus `visited`, nicht aus einem Zaehler: jeder Knoten wird
  // hoechstens einmal expandiert, der Stack ist danach zwangslaeufig leer. Der
  // frueher hier stehende Waechter (`maxIterations = Anzahl dataTypes`, danach
  // `if (iterations >= maxIterations) console.warn(...)`) hat genau den gesunden
  // Fall gemeldet: ein vollstaendiger Durchlauf durch alle Knoten erreicht die
  // Obergrenze und war von einem Abbruch nicht zu unterscheiden. Belegt im eigenen
  // gruenen Lauf — `bun test` meldete 294 pass / 0 fail und druckte dabei viermal
  // "Reached maximum iterations" aus tests/provider/datatype-provider.test.ts
  // (F-LIB-07, entfernt 2026-08-09).
  findDerivedDataTypesByDataType(dataTypeId: string): Record<string, DataType> {
    const result: Record<string, DataType> = {};
    const visited = new Set<string>();
    const stack = [dataTypeId];

    while (stack.length > 0) {
      const currentId = stack.pop()!;

      if (visited.has(currentId)) continue;

      visited.add(currentId);

      // Find all types that derive from currentId
      for (const relation of Object.values(this.project.derivations)) {
        if (relation.baseDataTypeId === currentId) {
          const derivedId = relation.dataTypeId;

          // Add to result (exclude starting type)
          if (derivedId !== dataTypeId && !result[derivedId]) {
            result[derivedId] = this.get(derivedId);
          }

          // Continue traversal
          if (!visited.has(derivedId)) {
            stack.push(derivedId);
          }
        }
      }
    }

    return result;
  }
  // Gleiche Traversierung in die andere Richtung, gleicher entfernter Waechter —
  // siehe den Kommentar an findDerivedDataTypesByDataType (F-LIB-07).
  findBaseDataTypesByDataType(dataTypeId: string): Record<string, DataType> {
    const result: Record<string, DataType> = {};
    const visited = new Set<string>();
    const stack = [dataTypeId];

    while (stack.length > 0) {
      const currentId = stack.pop()!;

      if (visited.has(currentId)) continue;

      visited.add(currentId);

      // Find all base types for currentId
      for (const relation of Object.values(this.project.derivations)) {
        if (relation.dataTypeId === currentId) {
          const baseId = relation.baseDataTypeId;

          // Add to result (exclude starting type)
          if (baseId !== dataTypeId && !result[baseId]) {
            result[baseId] = this.get(baseId);
          }

          // Continue traversal
          if (!visited.has(baseId)) {
            stack.push(baseId);
          }
        }
      }
    }

    return result;
  }
  removeDerivation(dataTypeId: string, baseDataTypeId: string): void {
    const derivationId = generateDerivationId(dataTypeId, baseDataTypeId);
    delete this.project.derivations[derivationId];
  }
  canDerive(dataTypeId: string, baseDataTypeId: string): boolean {
    return !this.findCircularDerivation(dataTypeId, baseDataTypeId); // can derive
  }
  // Der frueher hier stehende Zaehler hat nicht bloss falsch gewarnt, er hat
  // GEWORFEN — und zwar auf gesunden Projekten. `maxIterations` war die Anzahl der
  // dataTypes; bei einem leeren Projekt ist das 0, die Schleife lief nie, und die
  // Nachpruefung `0 >= 0` warf trotzdem. Gemessen 2026-08-09 gegen den echten
  // Provider (bun 1.3.14): n=0 und n=1 dataTypes -> THROW "Reached maximum
  // iterations", n>=2 -> canDerive = true. Ueber canDerive -> addDerivation
  // scheiterte damit die erste Derivation eines frischen Projekts deterministisch.
  // Terminierung garantiert `visited` (F-LIB-07, entfernt 2026-08-09).
  findCircularDerivation(dataTypeId: string, baseDataTypeId: string): boolean {
    // Direct self-derivation is circular
    if (dataTypeId === baseDataTypeId) return true;

    const visited = new Set<string>();
    const stack = [baseDataTypeId];

    while (stack.length > 0) {
      const currentId = stack.pop()!;

      if (visited.has(currentId)) continue;

      // Found target - circular dependency detected
      if (currentId === dataTypeId) return true;

      visited.add(currentId);

      // Add all derived types to stack
      for (const relation of Object.values(this.project.derivations)) {
        if (
          relation.dataTypeId === currentId &&
          !visited.has(relation.baseDataTypeId)
        ) {
          stack.push(relation.baseDataTypeId);
        }
      }
    }

    return false;
  }
  findByEndpoint(endpointId: string): Record<string, DataType> {
    return {
      ...this.findParameterDataTypesByEndpoint(endpointId),
      ...this.findResponseDataTypesByEndpoint(endpointId),
    };
  }

  // Data types referenced by the endpoint's per-location parameters
  findParameterDataTypesByEndpoint(
    endpointId: string,
  ): Record<string, DataType> {
    const endpoint = this.endpointProvider.get(endpointId);
    const filtered: Record<string, DataType> = {};

    for (const field of Object.values(parameterLocationFields)) {
      const dataTypeId = endpoint[field];
      if (dataTypeId !== undefined) {
        filtered[dataTypeId] = this.get(dataTypeId);
      }
    }
    return filtered;
  }

  findParameterDataTypeByEndpoint(
    endpointId: string,
    location: ParameterLocation,
  ): DataType | undefined {
    const endpoint = this.endpointProvider.get(endpointId);
    const dataTypeId = endpoint[parameterLocationFields[location]];
    if (dataTypeId === undefined) return undefined;

    return this.get(dataTypeId);
  }
  // Data types referenced by the endpoint's response associations
  findResponseDataTypesByEndpoint(
    endpointId: string,
  ): Record<string, DataType> {
    const filtered: Record<string, DataType> = {};
    for (const association of Object.values(
      this.project.endpointResponseDataTypeAssociations,
    )) {
      if (
        association.endpointId === endpointId &&
        association.dataTypeId !== undefined
      ) {
        filtered[association.dataTypeId] = this.get(association.dataTypeId);
      }
    }
    return filtered;
  }
  findByService(serviceId: string): Record<string, DataType> {
    const filtered: Record<string, DataType> = {};
    const endpoints = this.endpointProvider.findByService(serviceId);
    const events = this.eventProvider.findByService(serviceId);

    for (const endpointId of Object.keys(endpoints)) {
      const dataTypes = this.findByEndpoint(endpointId);
      for (const [id, dt] of Object.entries(dataTypes)) {
        filtered[id] = dt;
      }
    }
    for (const event of Object.values(events)) {
      filtered[event.payloadDataTypeId] = this.get(event.payloadDataTypeId);
    }
    return filtered;
  }

  findByProcess(processId: string): Record<string, DataType> {
    const process = this.processProvider.get(processId);
    // A job's process has no service whose data types it would share.
    return process.serviceId ? this.findByService(process.serviceId) : {};
  }
}

function generateDerivationId(dataTypeId: string, baseDataTypeId: string) {
  return dataTypeId + "_base_" + baseDataTypeId;
}
