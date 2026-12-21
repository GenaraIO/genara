import { IsString, IsOptional, IsArray } from 'class-validator';


export class ScanRepository {
  @IsString()
  source: string;
  @IsString()
  @IsOptional()
  branch?: string;
  @IsString()
  @IsArray()
  @IsOptional()
  skip?: string[];
  @IsString()
  @IsArray()
  @IsOptional()
  include?: string[];
}