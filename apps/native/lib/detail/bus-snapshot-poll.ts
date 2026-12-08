import type { BusSnapshot, SubwaySnapshot } from "@/lib/map/map-client";
import type { RefResult } from "@/lib/ref/ref-client";

/** 받은 스냅샷과 그 etag. 둘이 어긋나면 304가 엉뚱한 값을 되살리므로 한 칸에 같이 둔다. */
export interface BusSnapshotEntry {
	etag: string | null;
	snapshot: BusSnapshot | null;
}

type BusSnapshotResult = RefResult<
	{ etag: string; snapshot: BusSnapshot | SubwaySnapshot } | "not-modified"
>;

/** 304나 실패는 캐시에 있는 값을 그대로 둔다. 새 값만 etag와 함께 바꾼다. */
export function settleBusSnapshot(
	previous: BusSnapshotEntry | undefined,
	result: BusSnapshotResult
): BusSnapshotEntry {
	if (result.ok && result.value !== "not-modified") {
		return {
			etag: result.value.etag,
			snapshot: result.value.snapshot as BusSnapshot,
		};
	}
	return previous ?? { etag: null, snapshot: null };
}
