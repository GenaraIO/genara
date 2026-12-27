import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { DesignHintColumn } from './design-hint-column.dto';
import { Type } from 'class-transformer';
import { DesignHintForeignKey } from './design-hint-foreign-key.dto';


export class DesignHintDraft {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  id?: string;
  @IsString()
  name: string;
  @Type(() => DesignHintColumn)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  columns: DesignHintColumn[];
  @Type(() => DesignHintForeignKey)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  foreignKeys: DesignHintForeignKey[];
}