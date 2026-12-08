import type { MarkerVehicle } from "@/components/map/vehicle-markers";
import { lineColor } from "@/lib/map/line-color";
import type { NearbyTrain } from "@/lib/map/use-nearby-trains";
import type { ThemeMode } from "@/theme/tokens";

/** 근처 열차를 차량 마커로 바꾼다. 홈 지도와 역 상세가 함께 쓴다. */
export function nearbyMarkers(
	trains: readonly NearbyTrain[],
	mode: ThemeMode
): MarkerVehicle[] {
	return trains.map((train) => ({
		color: lineColor({ line: train.line, mode: "subway", name: "" }, mode),
		key: train.id,
		kind: "subway",
		motion: train.motion,
		observedPosition: train.observedPosition,
		shape: train.shape,
	}));
}
