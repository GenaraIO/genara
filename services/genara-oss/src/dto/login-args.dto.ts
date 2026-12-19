import { IsString, IsOptional, IsBoolean } from 'class-validator';


export class LoginArgs {
  @IsString()
  @IsOptional()
  apiBase?: string;
  @IsBoolean()
  @IsOptional()
  pat?: boolean;
  @IsBoolean()
  @IsOptional()
  password?: boolean;
}