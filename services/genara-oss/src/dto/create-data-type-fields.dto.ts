import { IsString, IsBoolean, ValidateIf } from 'class-validator';


export class CreateDataTypeFields {
  @IsString()
  name: string;
  @IsString()
  type: string;
  @IsBoolean()
  isRequired: boolean;
  @IsBoolean()
  isArray: boolean;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  isPredefined?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  typePlugin?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
}