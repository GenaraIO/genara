import { IsString, ValidateIf, IsBoolean, IsArray } from 'class-validator';


export class CreateCollection {
  @IsString()
  databaseId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  dataTypeId?: string;
  @IsBoolean()
  timestamps: boolean;
  @IsArray()
  fields: unknown[];
  @IsArray()
  indexes: unknown[];
}