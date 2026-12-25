import { IsString, IsOptional } from 'class-validator';


export class CreateFlow {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
}