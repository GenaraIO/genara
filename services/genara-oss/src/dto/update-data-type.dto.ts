import { IsString, IsOptional, IsArray } from 'class-validator';
import { UpdateDataTypeDeclaration } from './update-data-type-declaration.dto';
import { UpdateDataTypeFields } from './update-data-type-fields.dto';


export class UpdateDataType {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  declarationStyle?: string;
  @IsOptional()
  declaration?: UpdateDataTypeDeclaration;
  @IsArray()
  @IsOptional()
  fields?: UpdateDataTypeFields[];
  @IsString()
  @IsArray()
  @IsOptional()
  baseTypeIds?: string[];
}