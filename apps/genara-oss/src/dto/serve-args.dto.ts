import { IsInt, IsOptional } from 'class-validator';


export class ServeArgs {
  @IsInt()
  @IsOptional()
  port?: number;
}