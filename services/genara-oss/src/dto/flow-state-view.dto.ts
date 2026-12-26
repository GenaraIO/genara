import { IsString } from 'class-validator';


export class FlowStateView {
  @IsString()
  state: string;
}