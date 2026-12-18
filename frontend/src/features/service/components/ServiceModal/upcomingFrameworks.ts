import type { FrameworkOption } from "@/features/plugin";
import type { MessageKey } from "@/i18n";

export type UpcomingFramework = Omit<FrameworkOption, "description" | "enabled"> & {
  description: MessageKey<"service">;
};

// Not in the catalog yet; the id's last segment picks the brand mark in PluginIcon.
const UPCOMING: UpcomingFramework[] = [
  { id: "upcoming.express", name: "Express", language: "typescript", toolchain: "Node.js", description: "framework.upcoming.express" },
  { id: "upcoming.fastify", name: "Fastify", language: "typescript", toolchain: "Node.js", description: "framework.upcoming.fastify" },
  { id: "upcoming.hono", name: "Hono", language: "typescript", toolchain: "Bun · Edge", description: "framework.upcoming.hono" },
  { id: "upcoming.spring-boot", name: "Spring Boot", language: "java", toolchain: "JVM 21", description: "framework.upcoming.springBoot" },
  { id: "upcoming.gin", name: "Gin", language: "go", toolchain: "Go 1.23", description: "framework.upcoming.gin" },
  { id: "upcoming.django", name: "Django REST", language: "python", toolchain: "Python 3.13", description: "framework.upcoming.django" },
  { id: "upcoming.laravel", name: "Laravel", language: "php", toolchain: "PHP 8.4", description: "framework.upcoming.laravel" },
  { id: "upcoming.aspnet-core", name: "ASP.NET Core", language: "csharp", toolchain: ".NET 9", description: "framework.upcoming.aspnetCore" },
  { id: "upcoming.rails", name: "Ruby on Rails", language: "ruby", toolchain: "Ruby 3.4", description: "framework.upcoming.rails" },
];

/** The roadmap frameworks the catalog does not ship yet; one it ships drops out by name. */
export const listUpcomingFrameworks = (available: FrameworkOption[]): UpcomingFramework[] =>
  UPCOMING.filter(
    (upcoming) =>
      !available.some((framework) => framework.name.toLowerCase().startsWith(upcoming.name.toLowerCase())),
  );
