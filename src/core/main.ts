import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module";
import { json, urlencoded } from "express";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ["log", "error", "warn"] });
  app.use(json({ limit: "16mb" }));
  app.use(urlencoded({ extended: true, limit: "16mb" }));

  const port = Number(process.env.PORT || 5001);
  await app.listen(port, "0.0.0.0");
  console.log(`* Running on http://0.0.0.0:${port}`);
}

bootstrap();
