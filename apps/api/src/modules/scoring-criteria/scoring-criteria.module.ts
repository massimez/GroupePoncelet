import { Module } from "@nestjs/common";
import { ScoringCriteriaController } from "./scoring-criteria.controller";
import { ScoringCriteriaService } from "./scoring-criteria.service";

@Module({
	controllers: [ScoringCriteriaController],
	providers: [ScoringCriteriaService],
	exports: [ScoringCriteriaService],
})
export class ScoringCriteriaModule {}
