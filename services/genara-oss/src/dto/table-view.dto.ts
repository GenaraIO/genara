import { IsString, ValidateIf, IsArray, IsObject, ValidateNested, IsDate } from 'class-validator';
import { TableColumn } from './table-column.dto';
import { Type } from 'class-transformer';
import { TableForeignKey } from './table-foreign-key.dto';
import { TableIndex } from './table-index.dto';


export class TableView {
  @IsString()
  id: string;
  @IsString()
  databaseId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @Type(() => TableColumn)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  columns: TableColumn[];
  @Type(() => TableForeignKey)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  foreignKeys: TableForeignKey[];
  @Type(() => TableIndex)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  indexes: TableIndex[];
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}