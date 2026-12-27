import { IsString, ValidateIf, IsBoolean, IsArray, IsObject, ValidateNested, IsDate } from 'class-validator';
import { CollectionField } from './collection-field.dto';
import { Type } from 'class-transformer';
import { CollectionIndex } from './collection-index.dto';


export class CollectionView {
  @IsString()
  id: string;
  @IsString()
  databaseId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  dataTypeId: string | null;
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
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}