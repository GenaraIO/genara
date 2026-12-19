import { IsString, IsOptional } from 'class-validator';


export class InitArgs {
  @IsString()
  @IsOptional()
  name?: string;
}