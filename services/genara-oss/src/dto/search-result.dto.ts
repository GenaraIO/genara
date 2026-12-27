import { IsString, ValidateIf } from 'class-validator';


export class SearchResult {
  @IsString()
  type: string;
  @IsString()
  id: string;
  @IsString()
  title: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  subtitle?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  serviceId?: string;
}