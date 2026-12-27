import { IsString, IsInt, IsDate, IsArray, IsObject, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { NodeView } from './node-view.dto';
import { EdgeView } from './edge-view.dto';


export class FlowConnectionsViewFlow {
  @IsString()
  name: string;
  @IsString()
  description: string;
  @IsInt()
  version: number;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
  @Type(() => NodeView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  nodes: NodeView[];
  @Type(() => EdgeView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  edges: EdgeView[];
  @IsString()
  id: string;
}