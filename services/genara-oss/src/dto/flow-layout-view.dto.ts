import { IsInt, IsDate, IsArray, IsObject, ValidateNested, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { NodeView } from './node-view.dto';
import { EdgeView } from './edge-view.dto';


export class FlowLayoutView {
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
  @IsString()
  name: string;
  @IsString()
  description: string;
}