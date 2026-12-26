import { IsString, ValidateIf, IsObject, ValidateNested, IsArray } from 'class-validator';
import { UpdateEndpointResponseBody } from './update-endpoint-response-body.dto';
import { Type } from 'class-transformer';
import { UpdateEndpointResponseDataTypes } from './update-endpoint-response-data-types.dto';


export class UpdateEndpoint {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  method?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  path?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  queryParamDatatypeId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  pathParamDatatypeId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  bodyDatatypeId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  headerDatatypeId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  formDatatypeId?: string;
  @Type(() => UpdateEndpointResponseBody)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  responseBody?: UpdateEndpointResponseBody;
  @Type(() => UpdateEndpointResponseDataTypes)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  responseDataTypes?: UpdateEndpointResponseDataTypes[];
}