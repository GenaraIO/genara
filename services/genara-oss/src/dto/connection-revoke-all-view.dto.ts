import { IsInt, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ConnectionView } from './connection-view.dto';
import { Type } from 'class-transformer';


export class ConnectionRevokeAllView {
  @IsInt()
  created: number;
  @IsInt()
  existing: number;
  @Type(() => ConnectionView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  connections: ConnectionView[];
  @IsInt()
  removed: number;
}