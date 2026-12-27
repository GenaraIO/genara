import { IsString, ValidateIf, IsArray, IsObject, ValidateNested, IsDate } from 'class-validator';
import { DataTypeViewField } from './data-type-view-field.dto';
import { Type } from 'class-transformer';


export class DataTypeView {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  declarationStyle: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  declarationStylePlugin: string | null;
  @Type(() => DataTypeViewField)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fields: DataTypeViewField[];
  @IsString({ each: true })
  @IsArray()
  baseTypeIds: string[];
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}