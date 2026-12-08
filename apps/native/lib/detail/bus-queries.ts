import type { QueryClient } from "@tanstack/react-query";

import type { BusMap } from "@/lib/map/map-client";
import { loadRefMap, MAP_REF_STALE_MS } from "@/lib/map/use-map-data";
import { serverClient } from "@/lib/server/app-server";
import {
	type BusRouteViewSnapshot,
	settleBusRouteView,
} from "./bus-route-view-poll";
import { fetchBusRouteView } from "./detail-client";

/** 노선 보기는 30초마다 다시 받는다. 서버는 60초 캐시라 상류 호출은 늘지 않는다. */
const VIEW_POLL_MS = 30_000;

/**
 * 노선 보기 쿼리. 버스 노선 화면과 정류장 화면이 같은 캐시 칸을 쓰므로 정의를 여기 한 곳에 둔다.
 * 폴링 실패는 마지막 값과 받은 시각을 둔다.
 */
export function busRouteViewQuery(
	line: string,
	visible: boolean,
	queryClient: QueryClient
) {
	const queryKey = ["bus-detail", "view", line];
	return {
		enabled: visible,
		queryFn: async () =>
			settleBusRouteView(
				queryClient.getQueryData<BusRouteViewSnapshot>(queryKey),
				await fetchBusRouteView(serverClient, line),
				Date.now()
			),
		queryKey,
		refetchInterval: visible ? VIEW_POLL_MS : (false as const),
		staleTime: 0,
	};
}

/** 노선 참조 지도 쿼리. 버스 노선 화면과 정류장 화면이 같은 캐시 칸을 쓴다. */
export function busRefMapQuery(line: string, enabled: boolean) {
	return {
		enabled,
		queryFn: () => loadRefMap({ line, mode: "bus" }) as Promise<BusMap>,
		queryKey: ["map", "ref", `bus:${line}`],
		staleTime: MAP_REF_STALE_MS,
	};
}
