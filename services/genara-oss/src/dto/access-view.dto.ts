import { IsString, IsArray, IsObject, ValidateNested } from 'class-validator';
import { AccessViewFlow } from './access-view-flow.dto';
import { Type } from 'class-transformer';


export class AccessView {
  @IsString()
  serviceId: string;
  @Type(() => AccessViewFlow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  flows: AccessViewFlow[];
  @IsString()
  level: string;
}