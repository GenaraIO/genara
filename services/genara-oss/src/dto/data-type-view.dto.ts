import { IsArray, IsObject, ValidateNested } from 'class-validator';
import { DataTypeViewField } from './data-type-view-field.dto';
import { Type } from 'class-transformer';


export class DataTypeView {
  id: unknown;
  projectId: unknown;
  name: unknown;
  description: unknown;
  declarationStyle: unknown;
  declarationStylePlugin: unknown;
  @Type(() => DataTypeViewField)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fields: DataTypeViewField[];
  @IsArray()
  baseTypeIds: unknown[];
  createdAt: unknown;
  updatedAt: unknown;
}