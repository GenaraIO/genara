import { IsObject, ValidateNested, IsBoolean } from 'class-validator';
import { ConnectionView } from './connection-view.dto';
import { Type } from 'class-transformer';


export class CreateConnectionResult {
  @Type(() => ConnectionView)
  @IsObject()
  @ValidateNested()
  connection: ConnectionView;
  @IsBoolean()
  created: boolean;
}