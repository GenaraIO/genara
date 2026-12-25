import { IsString, IsOptional } from 'class-validator';


export class CreateActor {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  role?: string;
}