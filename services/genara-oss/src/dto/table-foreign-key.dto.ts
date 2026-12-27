import { IsString, IsArray, ValidateIf } from 'class-validator';


export class TableForeignKey {
  @IsString({ each: true })
  @IsArray()
  columnIds: string[];
  @IsString()
  targetTableId: string;
  @IsString({ each: true })
  @IsArray()
  targetColumnIds: string[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  onDelete?: string;
}