import { IsString, IsOptional, IsBoolean } from 'class-validator';


export class ConnectionQuery {
  @IsString()
  @IsOptional()
  of?: string;
  @IsString()
  @IsOptional()
  flow?: string;
  @IsBoolean()
  @IsOptional()
  unflowed?: boolean;
}