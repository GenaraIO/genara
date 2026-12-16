// The Nest app and its database client run as plain Node modules, not bundled by Next.
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: [
    '@nestjs/common',
    '@nestjs/core',
    '@nestjs/platform-express',
    '@prisma/client',
    '@prisma/adapter-libsql',
    'class-transformer',
    'class-validator',
    'reflect-metadata',
    '@genara-io/sdk',
    '@genara-io/sdk-spec',
    'typescript',
  ],
};

export default nextConfig;
