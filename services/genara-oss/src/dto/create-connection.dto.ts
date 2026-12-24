import { IsString, IsOptional } from 'class-validator';


export class CreateConnection {
  from: unknown;
  to: unknown;
  @IsString()
  @IsOptional()
  access?: string;
  @IsString()
  @IsOptional()
  flowId?: string;
}