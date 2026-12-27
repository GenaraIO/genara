import { IsBoolean, IsString, IsArray, IsDate, IsOptional, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';


export class VariableImportViewVariable {
  @IsBoolean()
  masked: boolean;
  @IsBoolean()
  appliesToFutureServices: boolean;
  @IsString()
  kind: string;
  @IsString({ each: true })
  @IsArray()
  serviceIds: string[];
  overrides: unknown;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
  @IsString()
  @IsOptional()
  fileName?: string | null;
  @IsString()
  id: string;
  @IsString()
  key: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  value: string | null;
}