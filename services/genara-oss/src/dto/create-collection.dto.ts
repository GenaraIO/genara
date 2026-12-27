import { IsString, ValidateIf, IsBoolean, IsArray, IsObject, ValidateNested } from 'class-validator';
import { CollectionField } from './collection-field.dto';
import { Type } from 'class-transformer';
import { CollectionIndex } from './collection-index.dto';


export class CreateCollection {
  @IsString()
  databaseId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  dataTypeId?: string;
  @IsBoolean()
  timestamps: boolean;
  @Type(() => CollectionField)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fields: CollectionField[];
  @Type(() => CollectionIndex)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  indexes: CollectionIndex[];
}