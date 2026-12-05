import { WATCH_MAX } from "@/lib/map/watch-registry";
import { arrivalStatus } from "@/lib/transit/eta-status";
import type { BusRouteViewResponse, StopRoutes } from "./detail-client";
import type { StopRouteRow } from "./stop-model";

export interface StopArrival {
	etaAt: number;
	stopsAway: number | null;
	vehicleId: string;
}

/**
 * 정류장에서 관측할 노선. 즐겨찾기(이 정류장을 지나는 것만)를 먼저, 나머지는 목록 순서로
 * 채워 `WATCH_MAX`에서 자른다. 중복 노선은 한 번만 센다.
 */
export function stopWatchLines(
	routes: StopRoutes["routes"],
	favoriteLines: ReadonlySet<string>
): string[] {
	const seen = new Set<string>();
	const favorites: string[] = [];
	const others: string[] = [];
	for (const { line } of routes) {
		if (seen.has(line)) {
			continue;
		}
		seen.add(line);
		(favoriteLines.has(line) ? favorites : others).push(line);
	}
	return [...favorites, ...others].slice(0, WATCH_MAX);
}

/** 그 seq 행의 차량 중 `etaAt > now`인 가장 빠른 도착. 없으면 null. */
export function stopArrival(
	view: BusRouteViewResponse,
	seq: number,
	now: number
): StopArrival | null {
	const vehicles = view.stops.find((entry) => entry.seq === seq)?.vehicles;
	let best: StopArrival | null = null;
	for (const vehicle of vehicles ?? []) {
		const { etaAt } = vehicle;
		if (etaAt === null || etaAt <= now) {
			continue;
		}
		if (best === null || etaAt < best.etaAt) {
			best = {
				etaAt,
				stopsAway: vehicle.stopsAway,
				vehicleId: vehicle.vehicleId,
			};
		}
	}
	return best;
}

/**
 * 도착이 있는 노선만 status를 실시간(view가 estimated면 추정) ETA로 바꾼다.
 * 나머지 행은 같은 객체로 둔다. 행과 노선은 같은 순서다(`stopModel`이 1:1로 만든다).
 */
export function stopLiveRows(
	rows: StopRouteRow[],
	routes: StopRoutes["routes"],
	views: ReadonlyMap<string, BusRouteViewResponse>,
	now: number
): StopRouteRow[] {
	return rows.map((row, index) => {
		const route = routes[index];
		const view = route === undefined ? undefined : views.get(route.line);
		if (route === undefined || view === undefined) {
			return row;
		}
		const arrival = stopArrival(view, route.seq, now);
		if (arrival === null) {
			return row;
		}
		return {
			...row,
			status: arrivalStatus({
				etaAt: arrival.etaAt,
				etaState: view.etaState,
				method: null,
				now,
			}),
		};
	});
}
