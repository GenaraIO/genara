import { IsString, IsObject, ValidateNested } from 'class-validator';
import { NodeViewPosition } from './node-view-position.dto';
import { Type } from 'class-transformer';


export class NodeView {
  @IsString()
  key: string;
  ref: unknown;
  @Type(() => NodeViewPosition)
  @IsObject()
  @ValidateNested()
  position: NodeViewPosition;
}