import { IsString, ValidateIf } from 'class-validator';


export class TableIndexColumn {
  @IsString()
  columnId: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  direction?: string;
}