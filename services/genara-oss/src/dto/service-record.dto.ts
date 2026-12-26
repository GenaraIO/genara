import { IsString, ValidateIf } from 'class-validator';


export class ServiceRecord {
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
  @ValidateIf((_object, value) => value !== undefined)
  baseUrl?: string;
}