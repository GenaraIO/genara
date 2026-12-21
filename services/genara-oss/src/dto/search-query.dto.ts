import { IsString, IsOptional, IsBoolean } from 'class-validator';


export class SearchQuery {
  @IsString()
  @IsOptional()
  q?: string;
  @IsString()
  @IsOptional()
  scope?: string;
  @IsBoolean()
  @IsOptional()
  excludeDescription?: boolean;
}