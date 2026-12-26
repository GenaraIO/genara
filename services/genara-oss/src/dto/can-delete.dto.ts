import { IsBoolean, IsString, IsArray, IsObject, ValidateNested, ValidateIf } from 'class-validator';
import { ReferenceGroup } from './reference-group.dto';
import { Type } from 'class-transformer';


export class CanDelete {
  @IsBoolean()
  canDelete: boolean;
  @IsString()
  planHash: string;
  @Type(() => ReferenceGroup)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  references: ReferenceGroup[];
  @Type(() => ReferenceGroup)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  kept?: ReferenceGroup[];
}