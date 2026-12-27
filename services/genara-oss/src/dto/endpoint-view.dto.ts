import { IsString, ValidateIf, IsArray, IsObject, ValidateNested, IsDate } from 'class-validator';
import { EndpointViewResponseDataType } from './endpoint-view-response-data-type.dto';
import { Type } from 'class-transformer';


export class EndpointView {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  serviceId: string;
  @IsString()
  name: string;
  @IsString()
  method: string;
  @IsString()
  path: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  queryParamDatatypeId: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  pathParamDatatypeId: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  bodyDatatypeId: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  headerDatatypeId: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  formDatatypeId: string | null;
  @Type(() => EndpointViewResponseDataType)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  responseDataTypes: EndpointViewResponseDataType[];
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}