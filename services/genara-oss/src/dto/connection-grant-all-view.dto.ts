import { IsInt, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ConnectionView } from './connection-view.dto';
import { Type } from 'class-transformer';


export class ConnectionGrantAllView {
  @IsInt()
  created: number;
  @IsInt()
  existing: number;
  @IsInt()
  removed: number;
  @Type(() => ConnectionView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  connections: ConnectionView[];
}