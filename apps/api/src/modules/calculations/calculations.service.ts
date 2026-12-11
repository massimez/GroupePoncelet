import {
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import { type Database, scoreCalculations, targets } from "@workspace/db";
import { replayCalculation } from "@workspace/domain";
import { eq } from "drizzle-orm";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { DATABASE_TOKEN } from "../../core/database/database.module";
import type { ReplayCalculationResponseDto } from "./dto/replay-calculation-response.dto";

@Injectable()
export class CalculationsService {
	constructor(@Inject(DATABASE_TOKEN) private readonly db: Database) {}

	async replay(
		calculationId: string,
		user: AuthenticatedUser,
	): Promise<ReplayCalculationResponseDto> {
		const [row] = await this.db
			.select({
				calculation: scoreCalculations,
				target: targets,
			})
			.from(scoreCalculations)
			.innerJoin(targets, eq(scoreCalculations.targetId, targets.id))
			.where(eq(scoreCalculations.id, calculationId))
			.limit(1);

		if (!row) {
			throw new NotFoundException(`Calcul introuvable (${calculationId}).`);
		}

		if (row.target.entity !== user.entity) {
			throw new ForbiddenException(
				"Accès refusé : ce calcul appartient à une autre entité.",
			);
		}

		const verification = replayCalculation({
			inputsSnapshot: row.calculation.inputsSnapshot,
			rulesSnapshot: row.calculation.rulesSnapshot,
			score: row.calculation.score,
			completeness: row.calculation.completeness,
			hasUnavailableCriteria: row.calculation.hasUnavailableCriteria,
			criteriaResults: row.calculation.criteriaResults,
		});

		return {
			calculationId: row.calculation.id,
			targetId: row.target.id,
			targetName: row.target.name,
			calculatedAt: row.calculation.calculatedAt.toISOString(),
			triggerSource: row.calculation.triggerSource,
			recordedScore: row.calculation.score,
			recomputedScore: verification.recomputed.score,
			recordedCompleteness: row.calculation.completeness,
			recomputedCompleteness: verification.recomputed.completeness,
			matchesRecorded: verification.matchesRecorded,
			inputsSnapshot: row.calculation.inputsSnapshot,
			rulesSnapshot: row.calculation.rulesSnapshot,
			recomputed: verification.recomputed,
		};
	}
}
