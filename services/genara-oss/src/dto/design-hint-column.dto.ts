import { IsString, IsBoolean, ValidateIf } from 'class-validator';


export class DesignHintColumn {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  type: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  primaryKey?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  listType?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  enumId?: string;
}