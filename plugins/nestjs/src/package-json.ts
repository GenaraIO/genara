/** `package.json`; the plugins that add packages or scripts merge into it. */

/** Alles, was NICHT vom Spec abhaengt -- in der Reihenfolge des Templates. */
const FIXED = {
  "version": "1.0.0",
  "author": "",
  "private": true,
  "license": "UNLICENSED",
  "scripts": {
    "build": "nest build",
    "start": "nest start",
    "start:dev": "nest start --watch",
    "start:debug": "nest start --debug --watch",
    "start:prod": "node dist/src/main",
    "test": "bun test --pass-with-no-tests src",
    "test:watch": "bun test --watch src",
    "test:cov": "bun test --coverage --pass-with-no-tests src",
  },
  "dependencies": {
    "@nestjs/common": "^12.0.1",
    "@nestjs/core": "^12.0.1",
    "@nestjs/platform-express": "^12.0.1",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.15.1",
    "dotenv": "^17.2.2",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.1",
  },
  "devDependencies": {
    "@nestjs/cli": "^12.0.0",
    "@nestjs/testing": "^12.0.1",
    "@types/bun": "^1.4.2",
    "@types/express": "^5.0.0",
    "@types/node": "^22.10.7",
    "typescript": "^6.0.3",
  },
};

// Only an app with a route to check has them.
const ACCESS_CONTROL = {
  "@nestjs/authentication": "^1.1.0",
  "@nestjs/authorization": "^1.0.0",
};

export const packageJson = (name: string, description?: string, isAccessChecked = false): string => {
  const pkg = {
    name,
    version: FIXED.version,
    description: description ?? '',
    author: FIXED.author,
    private: FIXED.private,
    license: FIXED.license,
    scripts: FIXED.scripts,
    dependencies: isAccessChecked ? { ...ACCESS_CONTROL, ...FIXED.dependencies } : FIXED.dependencies,
    devDependencies: FIXED.devDependencies,
  };
  return `${JSON.stringify(pkg, null, 2)}\n`;
};
