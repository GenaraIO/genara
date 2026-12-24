import { IsString, IsOptional, IsBoolean, IsArray } from 'class-validator';
import { UpdateEndpointResponseBody } from './update-endpoint-response-body.dto';
import { UpdateEndpointResponseDataTypes } from './update-endpoint-response-data-types.dto';


export class UpdateEndpoint {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  method?: string;
  @IsString()
  @IsOptional()
  path?: string;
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
  @IsBoolean()
  @IsOptional()
  denyAll?: boolean;
  @IsString()
  @IsOptional()
  formDatatypeId?: string;
  @IsOptional()
  responseBody?: UpdateEndpointResponseBody;
  @IsArray()
  @IsOptional()
  responseDataTypes?: UpdateEndpointResponseDataTypes[];
}