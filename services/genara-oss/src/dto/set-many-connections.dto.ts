import { IsString, IsArray, ValidateIf, IsObject, ValidateNested } from 'class-validator';
import { SetConnection } from './set-connection.dto';
import { Type } from 'class-transformer';


export class SetManyConnections {
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  remove?: string[];
  @Type(() => SetConnection)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  set?: SetConnection[];
}