import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ConnectionViewFlow } from './connection-view-flow.dto';
import { Type } from 'class-transformer';


export class ConnectionView {
  @IsString()
  id: string;
  from: unknown;
  to: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  access?: unknown;
  @Type(() => ConnectionViewFlow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  flows: ConnectionViewFlow[];
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}