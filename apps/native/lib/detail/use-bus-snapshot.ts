import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";

import { type BusSnapshot, fetchSnapshot } from "@/lib/map/map-client";
import { serverClient } from "@/lib/server/app-server";

/** 스냅샷은 10초마다 다시 받는다. 서버는 60초 캐시라 상류 호출은 늘지 않는다. */
const SNAPSHOT_POLL_MS = 10_000;

/** 버스 스냅샷. 304이면 앞서 받은 값을 그대로 둔다. */
export function useBusSnapshot(visible: boolean): BusSnapshot | null {
	const etag = useRef<string | null>(null);
	const last = useRef<BusSnapshot | null>(null);
	const query = useQuery({
		queryFn: async () => {
			const result = await fetchSnapshot(serverClient, "bus", etag.current);
			if (result.ok && result.value !== "not-modified") {
				etag.current = result.value.etag;
				last.current = result.value.snapshot as BusSnapshot;
			}
			return last.current;
		},
		queryKey: ["bus-detail", "snapshot"],
		refetchInterval: visible ? SNAPSHOT_POLL_MS : false,
		staleTime: 0,
	});
	return query.data ?? null;
}
