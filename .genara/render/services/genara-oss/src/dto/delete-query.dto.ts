import { IsBoolean, IsOptional, IsString } from 'class-validator';


export class DeleteQuery {
  @IsBoolean()
  @IsOptional()
  cascade?: boolean;
  @IsString()
  @IsOptional()
  plan?: string;
}