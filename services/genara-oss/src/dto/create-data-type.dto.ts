import { IsString, ValidateIf, IsObject, ValidateNested, IsArray } from 'class-validator';
import { CreateDataTypeDeclaration } from './create-data-type-declaration.dto';
import { Type } from 'class-transformer';
import { CreateDataTypeFields } from './create-data-type-fields.dto';


export class CreateDataType {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  declarationStyle?: string;
  @Type(() => CreateDataTypeDeclaration)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  declaration?: CreateDataTypeDeclaration;
  @IsString()
  name: string;
  @Type(() => CreateDataTypeFields)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fields?: CreateDataTypeFields[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  baseTypeIds?: string[];
}