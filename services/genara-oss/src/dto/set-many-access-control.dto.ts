import { IsString, IsArray, IsBoolean } from 'class-validator';


export class SetManyAccessControl {
  @IsString()
  @IsArray()
  endpointIds: string[];
  @IsString()
  actorType: string;
  @IsString()
  actorRef: string;
  @IsBoolean()
  allowed: boolean;
}