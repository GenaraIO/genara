import { IsString, ValidateIf } from 'class-validator';


export class DataTypeRecord {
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
  declarationStyle?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  declarationStylePlugin?: string;
}