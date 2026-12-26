import { IsString, ValidateIf, IsObject, ValidateNested, IsArray } from 'class-validator';
import { UpdateDataTypeDeclaration } from './update-data-type-declaration.dto';
import { Type } from 'class-transformer';
import { UpdateDataTypeFields } from './update-data-type-fields.dto';


export class UpdateDataType {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  declarationStyle?: string;
  @Type(() => UpdateDataTypeDeclaration)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  declaration?: UpdateDataTypeDeclaration;
  @Type(() => UpdateDataTypeFields)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fields?: UpdateDataTypeFields[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  baseTypeIds?: string[];
}