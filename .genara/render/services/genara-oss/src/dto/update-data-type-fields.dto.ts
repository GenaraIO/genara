import { IsString, IsBoolean, IsOptional } from 'class-validator';


export class UpdateDataTypeFields {
  @IsString()
  name: string;
  @IsString()
  type: string;
  @IsBoolean()
  isRequired: boolean;
  @IsBoolean()
  isArray: boolean;
  @IsBoolean()
  @IsOptional()
  isPredefined?: boolean;
  @IsString()
  @IsOptional()
  typePlugin?: string;
  @IsString()
  @IsOptional()
  description?: string;
}