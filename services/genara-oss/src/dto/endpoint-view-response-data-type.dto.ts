import { ValidateIf } from 'class-validator';


export class EndpointViewResponseDataType {
  isPredefinedDataType: unknown;
  isArray: unknown;
  createdAt: unknown;
  updatedAt: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  dataTypeId?: unknown;
  id: unknown;
  projectId: unknown;
  endpointId: unknown;
  httpStatusCode: unknown;
}