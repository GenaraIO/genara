import { IsString, ValidateIf } from 'class-validator';


export class ActorViewIdentity {
  @IsString()
  kind: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  role?: string;
}