import { IsString, ValidateIf, IsInt, IsArray } from 'class-validator';


export class RunLogLine {
  @IsString()
  kind: string;
  @IsString()
  source: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  version?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  phase?: string;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  files?: number;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  paths?: string[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  path?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  code?: string;
}