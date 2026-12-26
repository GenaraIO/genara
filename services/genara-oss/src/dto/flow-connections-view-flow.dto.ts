import { IsArray, IsObject, ValidateNested } from 'class-validator';
import { NodeView } from './node-view.dto';
import { Type } from 'class-transformer';
import { EdgeView } from './edge-view.dto';


export class FlowConnectionsViewFlow {
  version: unknown;
  createdAt: unknown;
  updatedAt: unknown;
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
  id: unknown;
  name: unknown;
  description: unknown;
}