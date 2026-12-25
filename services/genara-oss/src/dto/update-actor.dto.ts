import { IsString, IsOptional } from 'class-validator';


export class UpdateActor {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  role?: string;
}