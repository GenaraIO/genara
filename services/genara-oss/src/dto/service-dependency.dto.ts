import { IsString, IsInt, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ServiceDependencyFlow } from './service-dependency-flow.dto';
import { Type } from 'class-transformer';


export class ServiceDependency {
  @IsString()
  fromServiceId: string;
  @IsString()
  toServiceId: string;
  @IsInt()
  connections: number;
  @Type(() => ServiceDependencyFlow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  flows: ServiceDependencyFlow[];
}