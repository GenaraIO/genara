import { IsString, ValidateIf } from 'class-validator';


export class EndpointRecord {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
  @IsString()
  path: string;
  @IsString()
  serviceId: string;
  @IsString()
  method: string;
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
}