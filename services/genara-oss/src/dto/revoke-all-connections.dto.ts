import { IsString } from 'class-validator';


export class RevokeAllConnections {
  from: unknown;
  @IsString()
  serviceId: string;
}