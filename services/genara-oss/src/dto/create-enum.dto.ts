import { IsString, IsOptional, IsArray } from 'class-validator';


export class CreateEnum {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  kind: string;
  @IsArray()
  members: unknown[];
}