import { IsInt } from 'class-validator';


export class NodeViewPosition {
  @IsInt()
  x: number;
  @IsInt()
  y: number;
}