import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { TableColumn } from './table-column.dto';
import { Type } from 'class-transformer';
import { TableForeignKey } from './table-foreign-key.dto';
import { TableIndex } from './table-index.dto';


export class ReplaceTable {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @Type(() => TableColumn)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  columns?: TableColumn[];
  @Type(() => TableForeignKey)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  foreignKeys?: TableForeignKey[];
  @Type(() => TableIndex)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  indexes?: TableIndex[];
}