import { Module } from "@nestjs/common";
import { AppController } from "./controllers/app.controller";
import { GraphService } from "./services/graph.service";

@Module({
  controllers: [AppController],
  providers: [GraphService]
})
export class AppModule {}
