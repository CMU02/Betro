import type { MapRegion } from "@/lib/map/route-shape";

interface LatLng {
	latitude: number;
	longitude: number;
}

/** 처음 화면(줌 15)이 정류장 둘레로 넉넉히 보여 주는 거리(m). 버스가 모두 이 안이면 카메라를 옮기지 않는다. */
const NEAR_M = 500;
/** 이보다 먼 버스는 맞추지 않는다. 몇 정거장 밖 버스까지 넣으면 정류장 주변이 너무 작아진다. */
const MAX_FIT_M = 3000;
/** 가까운 순으로 이만큼만 화면에 넣는다. */
const FIT_COUNT = 3;
/** 가장 먼 버스 바깥으로 둘 여백(거리 비율). */
const PADDING_RATIO = 0.15;
const M_PER_DEG_LAT = 111_320;
const DEG_TO_RAD = Math.PI / 180;

function distanceM(from: LatLng, to: LatLng): number {
	const dy = (to.latitude - from.latitude) * M_PER_DEG_LAT;
	const dx =
		(to.longitude - from.longitude) *
		M_PER_DEG_LAT *
		Math.cos(from.latitude * DEG_TO_RAD);
	return Math.hypot(dx, dy);
}

/**
 * 정류장 지도의 첫 카메라를 다가오는 버스까지 넓힌 영역. 정류장을 가운데 두고 가까운 버스 세 대(3km 안)가
 * 여백과 함께 들어오게 한다. 버스가 없거나 모두 처음 화면 안이면 null이다(줌 15 그대로 둔다).
 */
export function stopFitRegion(
	stop: LatLng,
	vehicles: readonly LatLng[]
): MapRegion | null {
	const nearest = vehicles
		.map((vehicle) => ({ distance: distanceM(stop, vehicle), vehicle }))
		.filter((entry) => entry.distance <= MAX_FIT_M)
		.sort((a, b) => a.distance - b.distance)
		.slice(0, FIT_COUNT);
	const farthest = nearest.at(-1);
	if (farthest === undefined || farthest.distance <= NEAR_M) {
		return null;
	}
	let halfLat = 0;
	let halfLng = 0;
	for (const { vehicle } of nearest) {
		halfLat = Math.max(halfLat, Math.abs(vehicle.latitude - stop.latitude));
		halfLng = Math.max(halfLng, Math.abs(vehicle.longitude - stop.longitude));
	}
	halfLat *= 1 + PADDING_RATIO;
	halfLng *= 1 + PADDING_RATIO;
	return {
		latitude: stop.latitude - halfLat,
		latitudeDelta: 2 * halfLat,
		longitude: stop.longitude - halfLng,
		longitudeDelta: 2 * halfLng,
	};
}
