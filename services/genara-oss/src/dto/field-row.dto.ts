import { IsString, IsBoolean, ValidateIf } from 'class-validator';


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
  @ValidateIf((_object, value) => value !== undefined)
  dataTypePlugin?: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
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