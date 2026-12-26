import { IsObject, ValidateNested, IsBoolean } from 'class-validator';
import { ActorViewIdentity } from './actor-view-identity.dto';
import { Type } from 'class-transformer';


export class ActorView {
  id: unknown;
  name: unknown;
  description: unknown;
  @Type(() => ActorViewIdentity)
  @IsObject()
  @ValidateNested()
  identity: ActorViewIdentity;
  @IsBoolean()
  builtIn: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}