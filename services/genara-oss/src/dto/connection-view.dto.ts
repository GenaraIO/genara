import { IsString, IsArray, IsObject, ValidateNested, ValidateIf } from 'class-validator';
import { ConnectionViewFlow } from './connection-view-flow.dto';
import { Type } from 'class-transformer';
import { ElementRefView } from './element-ref-view.dto';


export class ConnectionView {
  @IsString()
  id: string;
  @Type(() => ConnectionViewFlow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  flows: ConnectionViewFlow[];
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
  @Type(() => ElementRefView)
  @IsObject()
  @ValidateNested()
  from: ElementRefView;
  @Type(() => ElementRefView)
  @IsObject()
  @ValidateNested()
  to: ElementRefView;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  access?: string;
}