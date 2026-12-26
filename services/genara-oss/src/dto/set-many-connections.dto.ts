import { IsArray, ValidateIf, IsString } from 'class-validator';


export class SetManyConnections {
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  set?: unknown[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  remove?: string[];
}