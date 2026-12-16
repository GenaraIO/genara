import { IsString, IsOptional } from 'class-validator';


export class CreateService {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  baseUrl?: string;
}