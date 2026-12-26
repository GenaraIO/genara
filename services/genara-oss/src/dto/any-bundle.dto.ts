import { IsNumber, IsString, ValidateIf, IsArray } from 'class-validator';


export class AnyBundle {
  @IsNumber()
  formatVersion: number;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  entry?: string;
  @IsArray()
  files: unknown[];
  dependencies: unknown;
  devDependencies: unknown;
  scripts: unknown;
}