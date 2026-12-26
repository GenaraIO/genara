import { IsString } from 'class-validator';


export class ActorViewIdentity {
  @IsString()
  kind: string;
  role: unknown;
}