import { IsNumber, IsString, IsOptional, IsArray } from 'class-validator';


export class AnyBundle {
  @IsNumber()
  formatVersion: number;
  @IsString()
  @IsOptional()
  entry?: string;
  @IsArray()
  files: unknown[];
  dependencies: unknown;
  devDependencies: unknown;
  scripts: unknown;
}