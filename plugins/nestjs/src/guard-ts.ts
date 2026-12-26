import { HELPERS } from '@genara-io/plugin-sdk';

/** `src/<service>.guard.ts` of the layout without folders. */
export const guardTs = (serviceName: string): string => {
  const Pascal = HELPERS.pascal(serviceName);
  const camel = HELPERS.camel(serviceName);
  const kebab = HELPERS.kebab(serviceName);
  return `import {
CanActivate,
ExecutionContext,
Injectable,
UnauthorizedException,
} from '@nestjs/common';
import { ${Pascal}Service } from './${kebab}.service';

@Injectable()
export class ${Pascal}Guard implements CanActivate {
constructor(private readonly ${camel}Service: ${Pascal}Service) {}

// Fail closed until implemented: a guard that returns true looks like authorization
// but grants everything. Implement it or remove it from the module, do not leave it passing.
async canActivate(context: ExecutionContext): Promise<boolean> {
  throw new UnauthorizedException('guard not implemented');
}
}`;
};
