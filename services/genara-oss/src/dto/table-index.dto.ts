import { IsBoolean, IsArray, IsObject, ValidateNested, IsString, ValidateIf } from 'class-validator';
import { TableIndexColumn } from './table-index-column.dto';
import { Type } from 'class-transformer';


export class TableIndex {
  @IsBoolean()
  unique: boolean;
  @Type(() => TableIndexColumn)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  columns: TableIndexColumn[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
}