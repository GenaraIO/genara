/**
 * src/decorators/cookies-dto.decorator.ts, portiert aus dem eingefrorenen Template (2026-08-26).
 *
 * Inhalt ist der gemessene Template-Render, nicht abgetippt: 1321 Bytes, sha1
 * 600761b164cf0f6c10d02f43bec5b3159d68d479. Der Paritaetstest in code-generator-service vergleicht diese
 * Datei byteweise gegen den Template-Render -- ein Zeichen Unterschied macht ihn rot
 * (gegengeprueft an nest-cli.json).
 */
export const COOKIES_DTO_DECORATOR = `import {
  createParamDecorator,
  ExecutionContext,
  BadRequestException,
} from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";

export function parseCookies(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};

  return cookieHeader
    .split(";")
    .map((v) => v.trim())
    .filter(Boolean)
    .reduce(
      (acc, cookie) => {
        const [key, ...valueParts] = cookie.split("=");
        const value = valueParts.join("=");
        acc[key] = decodeURIComponent(value || "");
        return acc;
      },
      {} as Record<string, string>,
    );
}

export const CookiesDto = createParamDecorator(
  (DtoClass: any, ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest();
    const cookies = req?.headers?.cookie || {};

    if (Object.keys(cookies).length === 0)
      throw new BadRequestException("No cookies provided");

    const dto = plainToInstance(DtoClass, parseCookies(cookies)) as object;
    const errors = validateSync(dto);

    if (errors.length) {
      const messages = errors
        .map((e) => Object.values(e.constraints || {}))
        .flat()
        .join("; ");
      throw new BadRequestException(messages || "Invalid cookies");
    }

    return dto;
  },
);`;
