import { IsObject, ValidateNested, IsBoolean, IsString, ValidateIf, IsDate } from 'class-validator';
import { ActorViewIdentity } from './actor-view-identity.dto';
import { Type } from 'class-transformer';


export class ActorView {
  @Type(() => ActorViewIdentity)
  @IsObject()
  @ValidateNested()
  identity: ActorViewIdentity;
  @IsBoolean()
  builtIn: boolean;
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}