import { IsString, ValidateIf } from 'class-validator';


export class DesignFix {
  @IsString()
  kind: string;
  @IsString()
  column: string;
  @ValidateIf((_object, value) => value !== undefined)
  type?: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  targetTableId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  targetTableName?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  targetColumn?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  table?: string;
  @ValidateIf((_object, value) => value !== undefined)
  keyType?: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  enumId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  enumName?: string;
}