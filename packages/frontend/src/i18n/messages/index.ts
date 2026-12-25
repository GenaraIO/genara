import type { Locale } from "../locale";
import enCommon from "./en/common.json";
import deCommon from "./de/common.json";
import enEnum from "./en/enum.json";
import deEnum from "./de/enum.json";
import enSearch from "./en/search.json";
import deSearch from "./de/search.json";
import enService from "./en/service.json";
import deService from "./de/service.json";
import enEvent from "./en/event.json";
import deEvent from "./de/event.json";
import enFunction from "./en/function.json";
import deFunction from "./de/function.json";
import enConnection from "./en/connection.json";
import deConnection from "./de/connection.json";
import enFlow from "./en/flow.json";
import deFlow from "./de/flow.json";
import enWorkload from "./en/workload.json";
import deWorkload from "./de/workload.json";
import enOverview from "./en/overview.json";
import deOverview from "./de/overview.json";
import enTable from "./en/table.json";
import deTable from "./de/table.json";
import enEndpoint from "./en/endpoint.json";
import deEndpoint from "./de/endpoint.json";
import enDataType from "./en/dataType.json";
import deDataType from "./de/dataType.json";
import enDataTypeBases from "./en/dataTypeBases.json";
import deDataTypeBases from "./de/dataTypeBases.json";
import enDataTypeFields from "./en/dataTypeFields.json";
import deDataTypeFields from "./de/dataTypeFields.json";
import enDataTypePlugins from "./en/dataTypePlugins.json";
import deDataTypePlugins from "./de/dataTypePlugins.json";
import enCollection from "./en/collection.json";
import deCollection from "./de/collection.json";
import enExport from "./en/export.json";
import deExport from "./de/export.json";
import enServiceDetail from "./en/serviceDetail.json";
import deServiceDetail from "./de/serviceDetail.json";
import enPlugin from "./en/plugin.json";
import dePlugin from "./de/plugin.json";
import enDatabase from "./en/database.json";
import deDatabase from "./de/database.json";
import enProject from "./en/project.json";
import deProject from "./de/project.json";
import enHistory from "./en/history.json";
import deHistory from "./de/history.json";
import enActivity from "./en/activity.json";
import deActivity from "./de/activity.json";
import enHttp from "./en/http.json";
import deHttp from "./de/http.json";
import enVariables from "./en/variables.json";
import deVariables from "./de/variables.json";
import enPages from "./en/pages.json";
import dePages from "./de/pages.json";
import enLayout from "./en/layout.json";
import deLayout from "./de/layout.json";
import enUi from "./en/ui.json";
import deUi from "./de/ui.json";
import enSettings from "./en/settings.json";
import deSettings from "./de/settings.json";
import enRuleSets from "./en/ruleSets.json";
import deRuleSets from "./de/ruleSets.json";

const en = {
  enum: enEnum,
  search: enSearch,
  service: enService,
  event: enEvent,
  function: enFunction,
  connection: enConnection,
  flow: enFlow,
  workload: enWorkload,
  overview: enOverview,
  table: enTable,
  endpoint: enEndpoint,
  dataType: enDataType,
  dataTypeBases: enDataTypeBases,
  dataTypeFields: enDataTypeFields,
  dataTypePlugins: enDataTypePlugins,
  collection: enCollection,
  export: enExport,
  serviceDetail: enServiceDetail,
  plugin: enPlugin,
  database: enDatabase,
  project: enProject,
  history: enHistory,
  activity: enActivity,
  http: enHttp,
  variables: enVariables,
  pages: enPages,
  layout: enLayout,
  ui: enUi,
  settings: enSettings,
  ruleSets: enRuleSets,
  common: enCommon,
};

export type Messages = typeof en;
type Catalog = { [N in keyof Messages]?: Partial<Record<keyof Messages[N], string>> };

const de: Catalog = {
  enum: deEnum,
  search: deSearch,
  service: deService,
  event: deEvent,
  function: deFunction,
  connection: deConnection,
  flow: deFlow,
  workload: deWorkload,
  overview: deOverview,
  table: deTable,
  endpoint: deEndpoint,
  dataType: deDataType,
  dataTypeBases: deDataTypeBases,
  dataTypeFields: deDataTypeFields,
  dataTypePlugins: deDataTypePlugins,
  collection: deCollection,
  export: deExport,
  serviceDetail: deServiceDetail,
  plugin: dePlugin,
  database: deDatabase,
  project: deProject,
  history: deHistory,
  activity: deActivity,
  http: deHttp,
  variables: deVariables,
  pages: dePages,
  layout: deLayout,
  ui: deUi,
  settings: deSettings,
  ruleSets: deRuleSets,
  common: deCommon,
};

// English is complete by definition; every other language may lack a key and falls back per text.
export const MESSAGES: Record<Locale, Catalog> = { en, de };
