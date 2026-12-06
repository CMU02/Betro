import { useQuery, useQueryClient } from "@tanstack/react-query";

import { type BusSnapshot, fetchSnapshot } from "@/lib/map/map-client";
import { serverClient } from "@/lib/server/app-server";
import { type BusSnapshotEntry, settleBusSnapshot } from "./bus-snapshot-poll";

/** 스냅샷은 10초마다 다시 받는다. 서버는 60초 캐시라 상류 호출은 늘지 않는다. */
const SNAPSHOT_POLL_MS = 10_000;
const SNAPSHOT_KEY = ["bus-detail", "snapshot"];

/**
 * 버스 스냅샷. 정류장 화면과 노선 화면이 같은 캐시 칸을 쓰므로 etag도 캐시의 값과 함께 둔다.
 * 304나 실패는 캐시의 값을 그대로 낸다.
 */
export function useBusSnapshot(visible: boolean): BusSnapshot | null {
	const queryClient = useQueryClient();
	const query = useQuery({
		enabled: visible,
		queryFn: async () => {
			const previous = queryClient.getQueryData<BusSnapshotEntry>(SNAPSHOT_KEY);
			const result = await fetchSnapshot(
				serverClient,
				"bus",
				previous?.snapshot ? previous.etag : null
			);
			return settleBusSnapshot(previous, result);
		},
		queryKey: SNAPSHOT_KEY,
		refetchInterval: visible ? SNAPSHOT_POLL_MS : false,
		staleTime: 0,
	});
	return query.data?.snapshot ?? null;
}
