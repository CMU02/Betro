import { t } from "@/lib/i18n/t";
import type { NearbyTrain } from "@/lib/map/use-nearby-trains";
import type { StationViewDirection } from "./detail-client";
import type { StationDirectionRow } from "./station-model";

const SUMMARY_SEPARATOR = " · ";

/** 도착 행의 열차 번호로 찾은, 이 역으로 오는 열차. 같은 열차가 여러 방향에 있으면 첫 방향만 쓴다. */
export function stationMapTrains(
	trains: NearbyTrain[],
	line: string,
	directions: StationDirectionRow[]
): { caption: string; train: NearbyTrain }[] {
	const captions = new Map<string, string>();
	for (const direction of directions) {
		for (const row of direction.rows) {
			if (row.trainNo !== null && !captions.has(row.trainNo)) {
				captions.set(row.trainNo, `${row.trainNo} · ${row.status.text}`);
			}
		}
	}
	const result: { caption: string; train: NearbyTrain }[] = [];
	for (const train of trains) {
		const caption =
			train.line === line ? captions.get(train.trainNo) : undefined;
		if (caption !== undefined) {
			result.push({ caption, train });
		}
	}
	return result;
}

/** 접힘 시트의 한 줄. 방면마다 가장 빠른 도착을 잇는다. */
export function stationSummary(directions: StationDirectionRow[]): string {
	const parts: string[] = [];
	for (const direction of directions) {
		const [first] = direction.rows;
		if (first !== undefined) {
			parts.push(`${direction.directionLabel} ${first.status.text}`);
		}
	}
	return parts.length === 0
		? t("stationDetail.noArrivals")
		: parts.join(SUMMARY_SEPARATOR);
}

/**
 * 모든 방향의 막차가 이미 지났고 도착 열차도 배차간격도 없으면 오늘 운행이 끝난 것이다.
 * 시간표가 없는 노선(`lastAt`이 null)은 종일 비어 있으므로 끝났다고 보지 않는다.
 */
export function stationServiceEnded(
	directions: readonly StationViewDirection[],
	now: number
): boolean {
	return (
		directions.length > 0 &&
		directions.every(
			(direction) =>
				direction.approaching.length === 0 &&
				direction.headwayMs === null &&
				direction.lastAt !== null &&
				now > direction.lastAt
		)
	);
}

/** 운행 종료 카드의 안내. 방면마다 첫차 시각을 "성수 방면 05:30" 꼴로 잇는다. */
export function stationEndedBody(directions: StationDirectionRow[]): string {
	const firsts: string[] = [];
	for (const direction of directions) {
		if (direction.firstLabel !== null) {
			firsts.push(`${direction.directionLabel} ${direction.firstLabel}`);
		}
	}
	return firsts.length === 0
		? t("stationDetail.noService")
		: t("stationDetail.endedBody", { first: firsts.join(", ") });
}
