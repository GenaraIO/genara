"use client";

import {
  Archive,
  BookOpen,
  Boxes,
  Braces,
  Cable,
  Clock,
  Container,
  Database,
  DatabaseZap,
  FileCheck,
  FileCode,
  FlaskConical,
  FileText,
  FolderTree,
  HeartPulse,
  KeyRound,
  ListChecks,
  Network,
  Plug,
  Puzzle,
  ScrollText,
  Settings2,
  Shapes,
  ShieldCheck,
  SquareTerminal,
  Table2,
  Timer,
  type LucideIcon,
} from "lucide-react";
import {
  siApachekafka,
  siApachemaven,
  siArgo,
  siCilium,
  siDjango,
  siDocker,
  siDotnet,
  siEnvoyproxy,
  siEslint,
  siExpress,
  siFastapi,
  siFastify,
  siFlyway,
  siGin,
  siGradle,
  siGitlab,
  siHelm,
  siHibernate,
  siHono,
  siJunit5,
  siLaravel,
  siLiquibase,
  siMariadb,
  siMongodb,
  siMongoose,
  siMqtt,
  siMysql,
  siNatsdotio,
  siNestjs,
  siOpenbao,
  siOpentelemetry,
  siPostgresql,
  siPrettier,
  siPrisma,
  siPydantic,
  siQuarkus,
  siRedis,
  siRenovate,
  siRubyonrails,
  siRuff,
  siSpring,
  siSpringboot,
  siSpringsecurity,
  siSqlalchemy,
  siSqlite,
  siSwagger,
  siTerraform,
  siZod,
  siGo,
  siJavascript,
  siKotlin,
  siOpenjdk,
  siPhp,
  siPython,
  siRuby,
  siTypescript,
  type SimpleIcon,
} from "simple-icons";
import { useState } from "react";
import type { PluginIconUrls } from "../../types";
import styles from "./PluginIcon.module.scss";

interface EngineIconProps {
  engineId: string;
  // Drawn as text when the engine has no brand mark, e.g. "Pg".
  mark: string;
  size?: number;
}

interface PluginIconProps {
  pluginId: string;
  size?: number;
  // Tints the box with the brand colour (or the accent for generic marks) instead of the neutral surface.
  tinted?: boolean;
  // Edge length of the box; defaults to the mark plus 16px.
  box?: number;
  // The plugin's own pictures from the catalog; the built-in mark stands in when there are none or they fail to load.
  icons?: PluginIconUrls;
}

// Keyed by the plugin name; a catalog plugin without an entry here or in GENERIC_MARKS fails PluginIcon.test.ts.
const BRAND_MARKS: Record<string, SimpleIcon> = {
  alembic: siSqlalchemy,
  "argocd-app": siArgo,
  "aspnet-core": siDotnet,
  "compose-backend": siDocker,
  "compose-tools": siDocker,
  "dependency-updates": siRenovate,
  django: siDjango,
  dockerfile: siDocker,
  "edge-proxy": siEnvoyproxy,
  eslint: siEslint,
  express: siExpress,
  "fastapi-service": siFastapi,
  fastify: siFastify,
  flyway: siFlyway,
  gin: siGin,
  "gitlab-ce": siGitlab,
  "gitlab-ci": siGitlab,
  "gitlab-terraform": siGitlab,
  gradle: siGradle,
  "helm-chart": siHelm,
  hibernate: siHibernate,
  hono: siHono,
  k3s: siTerraform,
  java: siOpenjdk,
  junit: siJunit5,
  kafka: siApachekafka,
  kotlin: siKotlin,
  laravel: siLaravel,
  liquibase: siLiquibase,
  maven: siApachemaven,
  mongoose: siMongoose,
  "monolith-mongodb": siMongodb,
  "monolith-postgres": siPostgresql,
  "monolith-sqlite": siSqlite,
  mqtt: siMqtt,
  nats: siNatsdotio,
  observability: siOpentelemetry,
  "openbao-secrets": siOpenbao,
  opentofu: siTerraform,
  pgvector: siPostgresql,
  nestjs: siNestjs,
  "pgvector-nestjs": siPostgresql,
  prettier: siPrettier,
  prisma: siPrisma,
  "prisma-migrations": siPrisma,
  pydantic: siPydantic,
  python: siPython,
  quarkus: siQuarkus,
  rails: siRubyonrails,
  redis: siRedis,
  ruff: siRuff,
  spring: siSpring,
  "spring-boot": siSpringboot,
  "spring-boot-service": siSpringboot,
  "spring-security": siSpringsecurity,
  sqlalchemy: siSqlalchemy,
  swagger: siSwagger,
  "terraform-node": siTerraform,
  typescript: siTypescript,
  "zero-trust-netpol": siCilium,
  zod: siZod,
};

const GENERIC_MARKS: Record<string, LucideIcon> = {
  "agent-tasks": ListChecks,
  "auth-guard": ShieldCheck,
  buckets: Archive,
  commander: SquareTerminal,
  "class-validator": FileCheck,
  constitution: ScrollText,
  "contract-md": FileText,
  "nextjs-ui": FileCode,
  "contract-tests": FlaskConical,
  "cron-function": Clock,
  databases: Database,
  devcontainer: Container,
  "edge-proxy-sts": KeyRound,
  "env-config": Settings2,
  "extended-types": Shapes,
  "fastapi-auth-guard": ShieldCheck,
  health: HeartPulse,
  "job-in-service": Timer,
  microservice: Boxes,
  "monorepo-base": FolderTree,
  "peer-client": Cable,
  "repo-readme": FileText,
  "service-contract": FileCode,
  "spec-docs": BookOpen,
  "spring-auth-guard": ShieldCheck,
  sqlmodel: Table2,
  "tcp-route": Network,
  "typed-client": Plug,
  valibot: Braces,
  valkey: DatabaseZap,
  "valkey-nestjs": DatabaseZap,
};

// Keyed by the language id a runtime contribution names; C# shares .NET's mark.
const LANGUAGE_MARKS: Record<string, SimpleIcon> = {
  csharp: siDotnet,
  go: siGo,
  java: siOpenjdk,
  javascript: siJavascript,
  kotlin: siKotlin,
  php: siPhp,
  python: siPython,
  ruby: siRuby,
  typescript: siTypescript,
};

const ENGINE_MARKS: Record<string, SimpleIcon> = {
  mariadb: siMariadb,
  mongodb: siMongodb,
  mysql: siMysql,
  postgresql: siPostgresql,
  redis: siRedis,
  sqlite: siSqlite,
};

// Marks this dark vanish on the dark theme, so they fall back to the text colour there.
const DARK_MARK_LUMINANCE = 0.12;

function readLuminance(hex: string): number {
  const [red, green, blue] = [0, 2, 4].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function BrandMark({ icon, size }: { icon: SimpleIcon; size: number }) {
  const isDark = readLuminance(icon.hex) < DARK_MARK_LUMINANCE;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={isDark ? styles.darkMark : undefined}
      fill={`#${icon.hex}`}
    >
      <path d={icon.path} />
    </svg>
  );
}

// The mark is keyed by the last segment of a path id ("genara/eslint"), a pin ("<uuid>/eslint") or an old reverse-DNS id.
const pickMarkKey = (pluginId: string) => pluginId.split(/[./]/).pop() ?? pluginId;

/** Whether the plugin has its own mark rather than the puzzle fallback. */
export const hasPluginMark = (pluginId: string) => {
  const key = pickMarkKey(pluginId);
  return key in BRAND_MARKS || key in GENERIC_MARKS;
};

/** The bare mark without its box, for chips and inline text. */
export function PluginMark({ pluginId, size = 14 }: { pluginId: string; size?: number }) {
  const key = pickMarkKey(pluginId);
  const brand = BRAND_MARKS[key];
  const Generic = GENERIC_MARKS[key] ?? Puzzle;
  return brand ? <BrandMark icon={brand} size={size} /> : <Generic size={size} aria-hidden="true" />;
}

/** A language's brand mark, or its code set as text where it has none. */
export function LanguageMark({ language, size = 14 }: { language: string; size?: number }) {
  const brand = LANGUAGE_MARKS[language];
  if (brand) return <BrandMark icon={brand} size={size} />;
  return (
    <span className={styles.textMark} aria-hidden="true">
      {language.slice(0, 2).toUpperCase()}
    </span>
  );
}

/**
 * The plugin's own picture, a PNG of the registry: the dark one on the dark theme when there is one. An image that does
 * not load (registry down, offline) gives way to the built-in mark.
 */
function OwnIcon({ icons, size, onFail }: { icons: PluginIconUrls; size: number; onFail: () => void }) {
  const dark = icons.iconDarkUrl ?? undefined;
  const image = (src: string, className?: string) => (
    // A plain img: the PNG comes from the registry as it is, next/image would proxy it through the studio.
    <img src={src} width={size} height={size} alt="" aria-hidden="true" loading="lazy" decoding="async" className={className} onError={onFail} />
  );
  if (!dark) return image(icons.iconUrl!);
  return (
    <>
      {image(icons.iconUrl!, styles.lightOnly)}
      {image(dark, styles.darkOnly)}
    </>
  );
}

export default function PluginIcon({ pluginId, size = 22, tinted = false, box = size + 16, icons }: PluginIconProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const own = icons?.iconUrl && failed !== icons.iconUrl ? icons : undefined;
  const brand = BRAND_MARKS[pickMarkKey(pluginId)];
  // An own picture brings its own colours: the box stays neutral.
  const brandTint = tinted && !own && brand && readLuminance(brand.hex) >= DARK_MARK_LUMINANCE;
  const tint = brandTint ? { background: `#${brand.hex}1F`, borderColor: `#${brand.hex}40` } : {};
  const genericTint = tinted && !own && !brand ? styles.tintedGeneric : "";

  return (
    <span className={`${styles.icon} ${genericTint}`} style={{ width: box, height: box, ...tint }}>
      {own ? <OwnIcon icons={own} size={size} onFail={() => setFailed(own.iconUrl ?? null)} /> : <PluginMark pluginId={pluginId} size={size} />}
    </span>
  );
}

export function EngineIcon({ engineId, mark, size = 18 }: EngineIconProps) {
  const brand = ENGINE_MARKS[engineId];

  return (
    <span className={styles.icon} style={{ width: size + 14, height: size + 14 }}>
      {brand ? <BrandMark icon={brand} size={size} /> : <span className={styles.textMark}>{mark}</span>}
    </span>
  );
}
