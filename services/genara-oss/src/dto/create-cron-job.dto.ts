import { IsString, IsOptional } from 'class-validator';


export class CreateCronJob {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  schedule: string;
  @IsString()
  @IsOptional()
  timezone?: string;
}