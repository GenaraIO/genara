import { IsString, IsBoolean, ValidateIf, IsArray } from 'class-validator';


export class TableColumn {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  type: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  nullable?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  listType?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  primaryKey?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  default?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  enumId?: string;
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  enumValues?: unknown[];
}