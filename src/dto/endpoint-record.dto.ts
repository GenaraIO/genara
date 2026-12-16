import { IsString, IsOptional } from 'class-validator';


export class EndpointRecord {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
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
}