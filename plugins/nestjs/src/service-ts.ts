import { HELPERS } from '@genara-io/plugin-sdk';

/** `src/<service>.service.ts` of the layout without folders; the client of a database is injected by its plugin. */
export const serviceTs = (serviceName: string): string => `import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';

@Injectable()
export class ${HELPERS.pascal(serviceName)}Service {
constructor() {} 
//User Defined Code Section, You can edit this
}
`;
