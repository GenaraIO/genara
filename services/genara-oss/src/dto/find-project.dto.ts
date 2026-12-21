import { IsInt, IsOptional, IsString, IsBoolean } from 'class-validator';


export class FindProject {
  @IsInt()
  @IsOptional()
  page?: number;
  @IsInt()
  @IsOptional()
  limit?: number;
  @IsString()
  @IsOptional()
  search?: string;
  @IsString()
  @IsOptional()
  sort?: string;
  @IsString()
  @IsOptional()
  tags?: string;
  @IsString()
  @IsOptional()
  plugins?: string;
  @IsString()
  @IsOptional()
  namespace?: string;
  @IsString()
  @IsOptional()
  excludeNamespaces?: string;
  @IsBoolean()
  @IsOptional()
  excludeDescription?: boolean;
}