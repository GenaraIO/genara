import { IsArray, IsObject, ValidateNested } from 'class-validator';
import { EndpointViewResponseDataType } from './endpoint-view-response-data-type.dto';
import { Type } from 'class-transformer';


export class EndpointView {
  id: unknown;
  projectId: unknown;
  serviceId: unknown;
  name: unknown;
  method: unknown;
  path: unknown;
  description: unknown;
  queryParamDatatypeId: unknown;
  pathParamDatatypeId: unknown;
  bodyDatatypeId: unknown;
  headerDatatypeId: unknown;
  formDatatypeId: unknown;
  @Type(() => EndpointViewResponseDataType)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  responseDataTypes: EndpointViewResponseDataType[];
  createdAt: unknown;
  updatedAt: unknown;
}