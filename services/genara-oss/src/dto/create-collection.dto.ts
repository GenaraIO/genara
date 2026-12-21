import { IsString, IsOptional, IsBoolean, IsArray } from 'class-validator';


export class CreateCollection {
  @IsString()
  databaseId: string;
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  dataTypeId?: string;
  @IsBoolean()
  timestamps: boolean;
  @IsArray()
  fields: unknown[];
  @IsArray()
  indexes: unknown[];
}