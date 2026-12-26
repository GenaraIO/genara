import { IsString } from 'class-validator';


export class FlowPaletteViewService {
  @IsString()
  id: string;
  @IsString()
  name: string;
}