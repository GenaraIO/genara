import { IsString, IsOptional, IsArray } from 'class-validator';
import { CreateDataTypeDeclaration } from './create-data-type-declaration.dto';
import { CreateDataTypeFields } from './create-data-type-fields.dto';


export class CreateDataType {
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  declarationStyle?: string;
  @IsOptional()
  declaration?: CreateDataTypeDeclaration;
  @IsString()
  name: string;
  @IsArray()
  @IsOptional()
  fields?: CreateDataTypeFields[];
  @IsString()
  @IsArray()
  @IsOptional()
  baseTypeIds?: string[];
}