import { IsBoolean, IsOptional, IsString, IsArray } from 'class-validator';
import { CreateEndpointResponseBody } from './create-endpoint-response-body.dto';
import { CreateEndpointResponseDataTypes } from './create-endpoint-response-data-types.dto';


export class CreateEndpoint {
  @IsBoolean()
  @IsOptional()
  denyAll?: boolean;
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  method?: string;
  @IsString()
  path: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  queryParamDatatypeId?: string;
  @IsString()
  @IsOptional()
  pathParamDatatypeId?: string;
  @IsString()
  @IsOptional()
  bodyDatatypeId?: string;
  @IsString()
  @IsOptional()
  headerDatatypeId?: string;
  @IsString()
  @IsOptional()
  formDatatypeId?: string;
  @IsOptional()
  responseBody?: CreateEndpointResponseBody;
  @IsArray()
  @IsOptional()
  responseDataTypes?: CreateEndpointResponseDataTypes[];
}