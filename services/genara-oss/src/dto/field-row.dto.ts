import { IsString, IsBoolean, IsOptional } from 'class-validator';


export class FieldRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  parentDataTypeId: string;
  @IsString()
  dataTypeId: string;
  @IsBoolean()
  isPredefinedDataType: boolean;
  @IsString()
  @IsOptional()
  dataTypePlugin?: string;
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsBoolean()
  isRequired: boolean;
  @IsBoolean()
  isArray: boolean;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}