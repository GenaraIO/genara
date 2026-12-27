import { IsString, IsBoolean, ValidateIf, IsObject, ValidateNested, IsArray, IsDate } from 'class-validator';
import { FieldConstraints } from './field-constraints.dto';
import { Type } from 'class-transformer';


export class DataTypeViewField {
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
  @ValidateIf((_object, value) => value !== null)
  dataTypePlugin: string | null;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsBoolean()
  isRequired: boolean;
  @IsBoolean()
  isNullable: boolean;
  @IsBoolean()
  isArray: boolean;
  @Type(() => FieldConstraints)
  @ValidateIf((_object, value) => value !== null)
  @IsObject()
  @ValidateNested()
  constraints: FieldConstraints | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  enumId: string | null;
  @IsArray()
  @ValidateIf((_object, value) => value !== null)
  enumValues: unknown[] | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  ruleSetId: string | null;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}