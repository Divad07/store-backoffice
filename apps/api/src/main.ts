import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { toNodeHandler } from "better-auth/node";
import express from "express";
import { AppModule } from "./app.module.js";
import { auth } from "./auth/auth.js";
import { config } from "./config.js";
import { prisma } from "./prisma/prisma.js";

async function bootstrap() {
  // Body parsing is turned off so Better Auth can read the raw request; JSON is re-enabled below for our routes.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const server = app.getHttpAdapter().getInstance() as express.Express;

  server.disable("x-powered-by");
  // The web app (and any HTTPS proxy in front of it) forwards the client IP.
  server.set("trust proxy", true);
  server.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Better Auth: sign-in, sign-out, 2FA, password reset, sessions.
  server.all("/api/auth/{*splat}", toNodeHandler(auth));
  // A webhook's signature covers its exact bytes, so they are kept as they came.
  server.use("/api/webhooks", express.raw({ type: () => true, limit: "1mb" }));
  server.use(express.json({ limit: "1mb" }));
  // Images and CSV imports are sent as the raw file.
  server.use("/api/catalog", express.raw({ type: ["image/*", "text/csv"], limit: "8mb" }));
  server.use("/api/customers", express.raw({ type: "text/csv", limit: "8mb" }));
  server.use("/api/content", express.raw({ type: "image/*", limit: "8mb" }));

  app.setGlobalPrefix("api");
  app.enableCors({ origin: config.WEB_ORIGIN.split(",").map((o) => o.trim()), credentials: true });
  app.enableShutdownHooks();

  await app.listen(config.PORT, "0.0.0.0");
  Logger.log(`API listening on :${config.PORT} (2FA required: ${config.REQUIRE_2FA})`, "Bootstrap");
}

bootstrap().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
