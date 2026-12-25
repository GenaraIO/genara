import { IsString, IsOptional, IsArray } from 'class-validator';


export class UpdateWorkload {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsArray()
  @IsOptional()
  serviceIds?: string[];
}