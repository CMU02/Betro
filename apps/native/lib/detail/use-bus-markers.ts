import { useMemo, useRef } from "react";

import type { MarkerVehicle } from "@/components/map/vehicle-markers";
import type { BusMap, BusSnapshotVehicle } from "@/lib/map/map-client";
import {
	type BusTrack,
	busTrackPoint,
	createBusTrack,
	type MotionState,
	observe,
} from "@/lib/map/motion";

const NO_MARKERS: MarkerVehicle[] = [];

/**
 * 노선 하나의 차량을 마커로 만들며 차량별 움직임을 `motion`에 이어 간다. 이번 관측에 없는 차량은 `motion`에서 뺀다.
 * 노선마다 `motion`을 따로 둬야 다른 노선의 차량을 지우지 않는다.
 */
export function advanceBusMarkers(
	motion: Map<string, MotionState>,
	track: BusTrack,
	vehicles: readonly BusSnapshotVehicle[],
	color: string,
	caption?: (vehicleId: string) => string | undefined
): MarkerVehicle[] {
	const seen = new Set<string>();
	const markers: MarkerVehicle[] = [];
	for (const vehicle of vehicles) {
		const point = busTrackPoint(track, vehicle);
		if (point === null) {
			continue;
		}
		seen.add(vehicle.vehId);
		const next = observe(motion.get(vehicle.vehId) ?? null, point);
		motion.set(vehicle.vehId, next.state);
		markers.push({
			caption: caption?.(vehicle.vehId),
			color,
			key: vehicle.vehId,
			kind: "bus",
			motion: next.state,
			observedPosition: { latitude: vehicle.lat, longitude: vehicle.lng },
			shape: track.shape,
		});
	}
	for (const key of motion.keys()) {
		if (!seen.has(key)) {
			motion.delete(key);
		}
	}
	return markers;
}

/**
 * 관측이 들어올 때마다 차량별 움직임을 이어 간다. `caption`은 차량 번호로 글자를 돌려주며,
 * 렌더마다 바뀌면 마커를 다시 계산하므로 부르는 쪽에서 `useCallback`으로 고정한다.
 */
export function useBusMarkers(
	map: BusMap | null,
	vehicles: BusSnapshotVehicle[],
	color: string,
	caption?: (vehicleId: string) => string | undefined
): MarkerVehicle[] {
	const motion = useRef(new Map<string, MotionState>());
	const track = useMemo(
		() => (map === null ? null : createBusTrack(map)),
		[map]
	);
	return useMemo(
		() =>
			track === null
				? NO_MARKERS
				: advanceBusMarkers(motion.current, track, vehicles, color, caption),
		[track, vehicles, color, caption]
	);
}
