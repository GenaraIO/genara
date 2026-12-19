import { IsString, IsOptional } from 'class-validator';


export class UpdateService {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  baseUrl?: string;
}