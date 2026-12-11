import { Module } from "@nestjs/common";
import { AuthModule } from "./core/auth/auth.module";
import { DatabaseModule } from "./core/database/database.module";
import { HealthController } from "./core/health/health.controller";
import { CalculationsModule } from "./modules/calculations/calculations.module";
import { RegistryModule } from "./modules/registry/registry.module";
import { ScoringCriteriaModule } from "./modules/scoring-criteria/scoring-criteria.module";
import { TargetsModule } from "./modules/targets/targets.module";

@Module({
	imports: [
		DatabaseModule,
		AuthModule,
		RegistryModule,
		ScoringCriteriaModule,
		TargetsModule,
		CalculationsModule,
	],
	controllers: [HealthController],
})
export class AppModule {}
