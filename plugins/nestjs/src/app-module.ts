import { HELPERS } from '@genara-io/plugin-sdk';

/** `src/app.module.ts` of the layout without folders; other plugins register their modules and providers in it. */
export const appModuleTs = (serviceName: string): string => {
  const pascal = HELPERS.pascal(serviceName);
  const kebab = HELPERS.kebab(serviceName);

  return `import { Module } from '@nestjs/common';
import { ${pascal}Controller } from './${kebab}.controller';
import { ${pascal}Service } from './${kebab}.service';

@Module({
imports: [],
controllers: [${pascal}Controller],
providers: [${pascal}Service],
})
export class AppModule {}
`;
};
