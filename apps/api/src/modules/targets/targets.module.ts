import { Module } from "@nestjs/common";
import { RegistryModule } from "../registry/registry.module";
import { ScoringCriteriaModule } from "../scoring-criteria/scoring-criteria.module";
import { TargetsController } from "./targets.controller";
import { TargetsService } from "./targets.service";

@Module({
	imports: [ScoringCriteriaModule, RegistryModule],
	controllers: [TargetsController],
	providers: [TargetsService],
	exports: [TargetsService],
})
export class TargetsModule {}
