import path from 'node:path';

// The /api routes import the backend from ../core and ../../services/genara-oss: Turbopack resolves and the standalone
// trace collects files from the repository root, not only from this folder.
const repositoryRoot = path.join(import.meta.dirname, '..', '..');

// The Nest app and its database client run as plain Node modules, not bundled by Next.
const nextConfig = {
  output: 'standalone',
  outputFileTracingRoot: repositoryRoot,
  turbopack: { root: repositoryRoot },
  serverExternalPackages: [
    '@nestjs/common',
    '@nestjs/core',
    '@nestjs/platform-express',
    '@prisma/client',
    '@prisma/adapter-libsql',
    'class-transformer',
    'class-validator',
    'reflect-metadata',
    '@genara-io/plugin-sdk',
    '@genara-io/model',
    'typescript',
  ],
};

export default nextConfig;
