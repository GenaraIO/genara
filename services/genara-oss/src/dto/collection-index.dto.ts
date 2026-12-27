import { IsString, IsArray, IsObject, ValidateNested, IsNumber, ValidateIf, IsBoolean } from 'class-validator';
import { CollectionIndexKey } from './collection-index-key.dto';
import { Type } from 'class-transformer';


export class CollectionIndex {
  @IsString()
  name: string;
  @Type(() => CollectionIndexKey)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  keys: CollectionIndexKey[];
  @IsString()
  kind: string;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  expireAfterSeconds?: number;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  partial?: boolean;
}