import { matchesEndpoint, type EventRow, type TypeRow } from "../../model";
import type { Connection, DatabaseLink, ServiceView } from "../../useServiceView";
import type { ViewAllKind } from "../shared/actions";

const contains = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase());

export const matchesType = (row: TypeRow, query: string) => contains(`${row.dataType.name} ${row.preview}`, query);

export const matchesEvent = (row: EventRow, query: string) => contains(`${row.event.name} ${row.payload}`, query);

const workflowNames = (workflows: { name: string }[]) => workflows.map((workflow) => workflow.name).join(" ");

export const matchesConnection = (entry: Connection, query: string) =>
  contains(`${entry.service.name} ${workflowNames(entry.workflows)}`, query);

export const matchesDatabase = (entry: DatabaseLink, query: string) =>
  contains(`${entry.name} ${workflowNames(entry.workflows)}`, query);

export function countMatches(kind: ViewAllKind, view: ServiceView, query: string): { shown: number; total: number } {
  switch (kind) {
    case "endpoints":
      return { shown: view.endpoints.filter((row) => matchesEndpoint(row, query)).length, total: view.endpoints.length };
    case "types":
      return { shown: view.types.filter((row) => matchesType(row, query)).length, total: view.types.length };
    case "events":
      return { shown: view.events.filter((row) => matchesEvent(row, query)).length, total: view.events.length };
    case "deps": {
      const all = [...view.uses, ...view.usedBy];
      const resources = view.databases;
      return {
        shown:
          all.filter((entry) => matchesConnection(entry, query)).length +
          resources.filter((entry) => matchesDatabase(entry, query)).length,
        total: all.length + resources.length,
      };
    }
  }
}
