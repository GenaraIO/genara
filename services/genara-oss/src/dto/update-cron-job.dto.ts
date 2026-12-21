import { IsString, IsOptional } from 'class-validator';


export class UpdateCronJob {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  schedule?: string;
  @IsString()
  @IsOptional()
  timezone?: string;
}