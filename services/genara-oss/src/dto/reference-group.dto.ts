import { IsString, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ReferenceItem } from './reference-item.dto';
import { Type } from 'class-transformer';


export class ReferenceGroup {
  @IsString()
  type: string;
  @IsString()
  label: string;
  @Type(() => ReferenceItem)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  items: ReferenceItem[];
}