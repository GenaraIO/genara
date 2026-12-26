import { IsString } from 'class-validator';


export class ServiceDependencyFlow {
  @IsString()
  id: string;
  @IsString()
  name: string;
}