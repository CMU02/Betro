import { useMemo, useRef } from "react";

import type { MarkerVehicle } from "@/components/map/vehicle-markers";
import type { BusMap, BusSnapshotVehicle } from "@/lib/map/map-client";
import {
	busTrackPoint,
	createBusTrack,
	type MotionState,
	observe,
} from "@/lib/map/motion";

const NO_MARKERS: MarkerVehicle[] = [];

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
	return useMemo(() => {
		if (track === null) {
			return NO_MARKERS;
		}
		const seen = new Set<string>();
		const markers: MarkerVehicle[] = [];
		for (const vehicle of vehicles) {
			const point = busTrackPoint(track, vehicle);
			if (point === null) {
				continue;
			}
			seen.add(vehicle.vehId);
			const next = observe(motion.current.get(vehicle.vehId) ?? null, point);
			motion.current.set(vehicle.vehId, next.state);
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
		for (const key of motion.current.keys()) {
			if (!seen.has(key)) {
				motion.current.delete(key);
			}
		}
		return markers;
	}, [track, vehicles, color, caption]);
}
