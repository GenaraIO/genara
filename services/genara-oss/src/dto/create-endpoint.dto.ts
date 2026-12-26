import { IsString, ValidateIf, IsObject, ValidateNested, IsArray } from 'class-validator';
import { CreateEndpointResponseBody } from './create-endpoint-response-body.dto';
import { Type } from 'class-transformer';
import { CreateEndpointResponseDataTypes } from './create-endpoint-response-data-types.dto';


export class CreateEndpoint {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  method?: string;
  @IsString()
  path: string;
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
  @Type(() => CreateEndpointResponseBody)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  responseBody?: CreateEndpointResponseBody;
  @Type(() => CreateEndpointResponseDataTypes)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  responseDataTypes?: CreateEndpointResponseDataTypes[];
}