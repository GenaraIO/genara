import type { ReactNode } from "react";
import type { ScopeKind } from "@genara-io/plugin-sdk/declaration";
import PluginDatabaseScope, { type ScopeDatabase } from "../PluginDatabaseScope/PluginDatabaseScope";
import PluginCronJobScope, { type ScopeCronJob } from "../PluginCronJobScope/PluginCronJobScope";
import PluginServiceScope, { type ScopeService } from "../PluginServiceScope/PluginServiceScope";
import PluginToolScope, { type ScopeTool } from "../PluginToolScope/PluginToolScope";
import { expandScope, findExternalTool, findJobRuntime } from "../../presentation";
import type { Plugin, PluginManifest } from "../../types";
import type { usePluginDraft } from "./usePluginDraft";

export type ScopeContext = {
  plugin: Plugin;
  draftState: ReturnType<typeof usePluginDraft>;
  services: ScopeService[];
  databases: ScopeDatabase[];
  cronJobs: ScopeCronJob[];
  tools: ScopeTool[];
  disabled: boolean;
};

// The databases of the kinds the plugin serves; a plugin that names none sees them all.
const databasesOf = (manifest: PluginManifest, databases: ScopeDatabase[]): ScopeDatabase[] => {
  const kinds = new Set((manifest.contributes?.persistence ?? []).map((offer) => offer.scope));
  return kinds.size === 0 ? databases : databases.filter((database) => database.kind !== undefined && kinds.has(database.kind as never));
};

// One entry per selection a manifest can declare; the drawer renders exactly the kinds its scope names.
export const SCOPE_SECTIONS: Record<ScopeKind, (context: ScopeContext) => ReactNode> = {
  service: ({ plugin, draftState, services, disabled }) => (
    <PluginServiceScope
      services={services}
      selected={draftState.draft.serviceIds}
      storedSelection={expandScope(plugin.installation.serviceIds, services.map((service) => service.id))}
      disabled={disabled}
      onChange={draftState.setServiceIds}
    />
  ),
  database: ({ plugin, draftState, databases, disabled }) => (
    <PluginDatabaseScope
      databases={databasesOf(plugin.manifest, databases)}
      selected={draftState.draft.databaseIds}
      disabled={disabled}
      onChange={draftState.setDatabaseIds}
    />
  ),
  job: ({ plugin, draftState, cronJobs, disabled }) => {
    const runtime = findJobRuntime(plugin.manifest);
    return runtime ? <PluginCronJobScope runtime={runtime} cronJobs={cronJobs} selected={draftState.draft.cronJobIds} disabled={disabled} onChange={draftState.setCronJobIds} /> : null;
  },
  tool: ({ plugin, draftState, tools, disabled }) => {
    const contribution = findExternalTool(plugin.manifest);
    return contribution ? <PluginToolScope contribution={contribution} tools={tools} selected={draftState.draft.toolIds} disabled={disabled} onChange={draftState.setToolIds} /> : null;
  },
};
