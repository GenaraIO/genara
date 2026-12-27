import { IsString, IsObject, ValidateNested } from 'class-validator';
import { ElementRefView } from './element-ref-view.dto';
import { Type } from 'class-transformer';
import { NodeViewPosition } from './node-view-position.dto';


export class NodeView {
  @IsString()
  key: string;
  @Type(() => ElementRefView)
  @IsObject()
  @ValidateNested()
  ref: ElementRefView;
  @Type(() => NodeViewPosition)
  @IsObject()
  @ValidateNested()
  position: NodeViewPosition;
}