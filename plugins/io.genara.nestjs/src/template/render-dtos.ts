import {
  ProjectSpecificationAPI,
  type DataType,
  type ProjectSpecification,
} from "@genara-io/model";
import { GenaraFolder as Folder, GenaraFile as File, genara as t, kebabCase } from "@knochengesichters1/genarajs";
import { declarationFor } from "./declaration";
import { requestDTO } from "./dto";
import { assertInputVersion, type PluginInput } from "./plugin-input";

// A DTO file per type the service's endpoints and events reach, nested project types included.
function collectDtoDataTypes(api: ProjectSpecificationAPI, roots: Record<string, DataType>): DataType[] {
  const found = new Map<string, DataType>();
  const stack = Object.values(roots).filter((dataType) => !dataType.isPredefined);
  while (stack.length > 0) {
    const dataType = stack.pop()!;
    if (found.has(dataType.id!)) continue;
    found.set(dataType.id!, dataType);
    for (const field of Object.values(api.fieldProvider.findByDataTypeId(dataType.id!))) {
      const nested = api.dataTypeProvider.get(field.dataTypeId);
      if (!nested.isPredefined) stack.push(nested);
    }
  }
  return [...found.values()];
}

// An association whose variable was deleted makes the variable provider throw; it is skipped here.
const dropDanglingVariables = (model: ProjectSpecification): ProjectSpecification => ({
  ...model,
  variableServiceAssociations: Object.fromEntries(
    Object.entries(model.variableServiceAssociations ?? {}).filter(
      ([, association]) => model.variables?.[association.variableId] !== undefined,
    ),
  ),
});

/** The DTO files of one service as a folder tree (`<service>/src/dto/*.dto.ts`); no pipe, since the monolith never resolves a schema declaration style. */
export const renderDtos = ({
  serviceId,
  model,
  plugins = {},
}: {
  serviceId: string;
  model: ProjectSpecification;
  plugins?: PluginInput;
}) => {
  assertInputVersion(plugins);
  model = dropDanglingVariables(model);
  const service = model.services[serviceId]!;
  const api = new ProjectSpecificationAPI(model);
  const datatypes = api.dataTypeProvider.findByService(serviceId);
  return Folder(t`${kebabCase(service.name)}`, [
    Folder(t`src`, [
      Folder(
        t`dto`,
        collectDtoDataTypes(api, datatypes).map((value) =>
          File(t`${kebabCase(value.name)}.dto.ts`, [requestDTO(api, value, declarationFor(value.id, plugins), plugins)]),
        ),
      ),
    ]),
  ]);
};
