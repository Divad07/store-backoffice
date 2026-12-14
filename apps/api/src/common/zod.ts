import { BadRequestException } from "@nestjs/common";
import type { ZodType } from "zod";

/** Validate a request body or query with a Zod schema, returning a 400 with field errors on failure. */
export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      message: result.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
      issues: result.error.issues,
    });
  }
  return result.data;
}
