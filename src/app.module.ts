import { Module } from "@nestjs/common";
import { AppController } from "./app.controller";
import { GraphService } from "./services/graph.service";

@Module({
  controllers: [AppController],
  providers: [GraphService]
})
export class AppModule {}
