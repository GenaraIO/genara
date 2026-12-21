import { IsString, IsOptional, IsArray } from 'class-validator';


export class UpdateEnum {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  kind?: string;
  @IsArray()
  @IsOptional()
  members?: unknown[];
}