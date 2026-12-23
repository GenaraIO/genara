import { defineManifest } from '@genara-io/plugin-sdk';

/** plugin.json is written from this (`bun run manifest`); tests/manifest.test.ts keeps the two equal. */
export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/fastapi',
  version: '1.18.1',
  displayName: 'FastAPI',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'A FastAPI service per spec service: router, Pydantic schemas, app entry point and project files — the Python counterpart of NestJS.',
  vendor: 'Genara',
  category: 'framework',
  docsUrl: 'https://fastapi.tiangolo.com/',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'services/*/requirements.txt',
    'services/*/app/__init__.py',
    'services/*/app/main.py',
    'services/*/app/config.py',
    'services/*/app/routes.py',
    'services/*/app/schemas.py',
    'services/*/app/auth.py',
    'services/*/.env-example',
    'services/*/.gitignore',
    'services/*/README.md',
    'services/*/CLAUDE.md',
  ],
  // FastAPI validates every body with Pydantic, so the style a data type falls back to must exist.
  dependencies: { 'genara/pydantic': '^1.6.0' },
  extends: { 'genara/sqlmodel': '^1.0.0' },
  compatibleWith: {},
  conflictsWith: ['genara/fastapi-service'],
  target: 'service',
  contributes: {
    // The whole runtime: no language plugin adds toolchain, images or the builder stage.
    runtime: {
      language: 'python',
      detect: { files: ['pyproject.toml', 'requirements.txt'], dependencies: ['fastapi'] },
      toolchain: {
        name: 'pip',
        image: 'python:3.13-slim-trixie@sha256:e48f59cdba69a3cbd9ed2cf0f348d90d45a8d350d98134cf1070bc106ee9ed90',
        install: ['pip install --no-cache-dir -r requirements.txt'],
      },
      test: {
        // The import catches a broken app before Kaniko runs.
        run: [
          'python -c "import app.main"',
          'if [ -d tests ]; then pip install --no-cache-dir pytest && python -m pytest --junitxml=junit-unit.xml; fi',
        ],
        junit: 'junit-unit.xml',
      },
      container: {
        strategy: 'dockerfile',
        builder: {
          image: 'python:3.13-slim-trixie@sha256:e48f59cdba69a3cbd9ed2cf0f348d90d45a8d350d98134cf1070bc106ee9ed90',
          copy: ['requirements.txt'],
          run: ['pip install --no-cache-dir --no-compile --target /build/deps -r requirements.txt'],
        },
        image: 'gcr.io/distroless/python3-debian13:nonroot@sha256:6c4cb3bfa4b555429dd19541796a6ba6b30c84675b460bd0bd5072f7d5bdae71',
        env: { PYTHONPATH: '/app/deps', PYTHONDONTWRITEBYTECODE: '1', PYTHONUNBUFFERED: '1' },
        copy: [
          { from: 'build', source: '/build/deps', target: './deps' },
          { source: 'app', target: './app' },
        ],
        entrypoint: ['python3', '-m', 'app.main'],
        ignore: [
          '.git',
          '.gitignore',
          '.venv',
          'venv',
          '__pycache__',
          '*.pyc',
          '.pytest_cache',
          '.ruff_cache',
          '.mypy_cache',
          'tests',
          '*.log',
          'Dockerfile',
          '.dockerignore',
          '.env',
          '.env.*',
          'docker-compose*.yaml',
          'README.md',
        ],
      },
      features: { pathModels: 'depends' },
    },
  },
  migratesFrom: [],
});

export default manifestSource;
