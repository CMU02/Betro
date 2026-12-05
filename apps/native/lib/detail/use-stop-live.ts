import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useSyncExternalStore,
} from "react";

import type { MarkerVehicle } from "@/components/map/vehicle-markers";
import { useAppTheme } from "@/contexts/app-theme-context";
import { appFavorites } from "@/lib/favorites/app-favorites";
import { appWatchRegistry } from "@/lib/map/app-watch-registry";
import { lineColor } from "@/lib/map/line-color";
import type { BusMap, BusSnapshotVehicle } from "@/lib/map/map-client";
import {
	type BusTrack,
	createBusTrack,
	type MotionState,
} from "@/lib/map/motion";
import { loadRefMap, MAP_REF_STALE_MS } from "@/lib/map/use-map-data";
import { serverClient } from "@/lib/server/app-server";
import { arrivalStatus } from "@/lib/transit/eta-status";
import { lineVehicles } from "./bus-route-model";
import {
	type BusRouteViewSnapshot,
	busRouteViewAt,
	settleBusRouteView,
} from "./bus-route-view-poll";
import {
	type BusRouteViewResponse,
	fetchBusRouteView,
	type StopRoutes,
} from "./detail-client";
import { stopArrival, stopLiveRows, stopWatchLines } from "./stop-live";
import { type StopRouteRow, stopModel } from "./stop-model";
import { advanceBusMarkers } from "./use-bus-markers";
import { useBusSnapshot } from "./use-bus-snapshot";
import { useNowMs } from "./use-now-ms";

const WATCH_OWNER = "stop-detail";
/** 노선 보기는 30초마다 다시 받는다. 서버는 60초 캐시라 상류 호출은 늘지 않는다. */
const VIEW_POLL_MS = 30_000;
const CAPTION_SEPARATOR = "\n";
const CAPTION_FIELD = "\t";
const NO_ROUTES: StopRoutes["routes"] = [];
const NO_VEHICLES: BusSnapshotVehicle[] = [];
const NO_MARKERS: MarkerVehicle[] = [];

export interface StopLive {
	live: boolean;
	/** 지도를 그리는 노선 지도를 모두 못 받았을 때 다시 받는다. */
	mapRetry: (() => void) | null;
	markers: MarkerVehicle[];
	now: number;
	rows: StopRouteRow[] | null;
	/** 관측한 노선 보기 중 가장 최근에 받은 상류 시각. 아직 없으면 null. */
	updatedAt: number | null;
}

interface StopLayer {
	color: string;
	line: string;
	map: BusMap;
	seq: number;
	shortName: string;
	track: BusTrack;
}

/** 보이는 동안만 이 노선들을 관측하도록 알린다. 안 보이거나 화면이 닫히면 놓는다. */
function useWatchLines(lines: string[], visible: boolean) {
	useEffect(() => {
		if (visible && lines.length > 0) {
			appWatchRegistry.claim(WATCH_OWNER, lines);
		} else {
			appWatchRegistry.release(WATCH_OWNER);
		}
	}, [lines, visible]);
	useEffect(() => () => appWatchRegistry.release(WATCH_OWNER), []);
}

function parseCaptions(key: string): Map<string, string> {
	const captions = new Map<string, string>();
	for (const entry of key.split(CAPTION_SEPARATOR)) {
		const [vehicleId, text] = entry.split(CAPTION_FIELD);
		if (vehicleId && text) {
			captions.set(vehicleId, text);
		}
	}
	return captions;
}

/**
 * 정류장 상세의 실시간. 즐겨찾기 노선을 먼저 최대 6개 관측해 노선 행의 도착을 실시간으로 바꾸고,
 * 그 노선의 버스를 지도 마커로 만든다. 마커 캡션은 노선마다 다음에 도착하는 차량에만 붙는다.
 */
export function useStopLive(
	stop: StopRoutes | null,
	visible: boolean
): StopLive {
	const queryClient = useQueryClient();
	const { isDark } = useAppTheme();
	const favorites = useSyncExternalStore(
		appFavorites.subscribe,
		appFavorites.get
	);
	const routes = stop?.routes ?? NO_ROUTES;
	const lines = useMemo(() => {
		const favoriteLines = new Set<string>();
		for (const favorite of favorites) {
			if (favorite.kind === "route") {
				favoriteLines.add(favorite.line);
			}
		}
		return stopWatchLines(routes, favoriteLines);
	}, [routes, favorites]);
	useWatchLines(lines, visible);

	const viewQueries = useQueries({
		queries: lines.map((line) => {
			const queryKey = ["bus-detail", "view", line];
			return {
				queryFn: async () =>
					settleBusRouteView(
						queryClient.getQueryData<BusRouteViewSnapshot>(queryKey),
						await fetchBusRouteView(serverClient, line),
						Date.now()
					),
				queryKey,
				refetchInterval: visible ? VIEW_POLL_MS : false,
				staleTime: 0,
			};
		}),
	});
	const mapQueries = useQueries({
		queries: lines.map((line) => ({
			queryFn: () => loadRefMap({ line, mode: "bus" }) as Promise<BusMap>,
			queryKey: ["map", "ref", `bus:${line}`],
			staleTime: MAP_REF_STALE_MS,
		})),
	});
	const snapshot = useBusSnapshot(visible);
	// 도착은 1초마다 다시 센다. 폴링이 오래 실패하면 마지막 응답을 추정으로 내린다.
	const now = useNowMs(visible);

	const views = new Map<string, BusRouteViewResponse>();
	let updatedAt: number | null = null;
	let live = false;
	for (const [index, line] of lines.entries()) {
		const view = busRouteViewAt(viewQueries[index]?.data, now);
		if (view === null) {
			continue;
		}
		views.set(line, view);
		live = live || view.etaState === "live";
		if (view.fetchedAt !== null && view.fetchedAt > (updatedAt ?? 0)) {
			updatedAt = view.fetchedAt;
		}
	}

	// 배차간격은 정적 자료라 응답을 받을 때의 시각 하나로 계산한다.
	const baseRows = useMemo(
		() => (stop === null ? null : stopModel(stop, Date.now())),
		[stop]
	);
	const rows =
		stop === null || baseRows === null
			? null
			: stopLiveRows(baseRows, stop.routes, views, now);

	// 노선 지도는 받을 때만 새 객체라 받은 시각과 상태가 바뀔 때만 층을 다시 만든다.
	const mapSignature = mapQueries
		.map((query) => `${query.dataUpdatedAt}:${query.status}`)
		.join(",");
	const mode = isDark ? "dark" : "light";
	// biome-ignore lint/correctness/useExhaustiveDependencies: 지도 응답이 바뀔 때만(mapSignature) 다시 만든다.
	const layers = useMemo(() => {
		const built: StopLayer[] = [];
		for (const [index, line] of lines.entries()) {
			const map = mapQueries[index]?.data;
			const route = routes.find((entry) => entry.line === line);
			const track = map === undefined ? null : createBusTrack(map);
			if (map === undefined || route === undefined || track === null) {
				continue;
			}
			built.push({
				color: lineColor(
					{
						mode: "bus",
						name: route.shortName,
						region: "seoul",
						routeType: route.routeType,
					},
					mode
				),
				line,
				map,
				seq: route.seq,
				shortName: route.shortName,
				track,
			});
		}
		return built;
	}, [lines, routes, mode, mapSignature]);

	const layerVehicles = useMemo(
		() =>
			layers.map((layer) =>
				snapshot === null
					? NO_VEHICLES
					: lineVehicles(layer.map, snapshot.vehicles)
			),
		[layers, snapshot]
	);

	// 노선마다 다음에 도착하는 차량 하나에만 "146 · 3분"을 붙인다. 글자가 바뀔 때만 마커를 다시 만든다.
	const captionKey = layers
		.flatMap((layer) => {
			const view = views.get(layer.line);
			const arrival =
				view === undefined ? null : stopArrival(view, layer.seq, now);
			if (view === undefined || arrival === null) {
				return [];
			}
			const { text } = arrivalStatus({
				etaAt: arrival.etaAt,
				etaState: view.etaState,
				method: null,
				now,
			});
			return [
				`${arrival.vehicleId}${CAPTION_FIELD}${layer.shortName} · ${text}`,
			];
		})
		.join(CAPTION_SEPARATOR);
	const captions = useMemo(() => parseCaptions(captionKey), [captionKey]);

	const motion = useRef(new Map<string, Map<string, MotionState>>());
	const caption = useCallback(
		(vehicleId: string) => captions.get(vehicleId),
		[captions]
	);
	const markers = useMemo(() => {
		const seenLines = new Set<string>();
		const all: MarkerVehicle[] = [];
		for (const [index, layer] of layers.entries()) {
			seenLines.add(layer.line);
			let lineMotion = motion.current.get(layer.line);
			if (lineMotion === undefined) {
				lineMotion = new Map<string, MotionState>();
				motion.current.set(layer.line, lineMotion);
			}
			all.push(
				...advanceBusMarkers(
					lineMotion,
					layer.track,
					layerVehicles[index] ?? NO_VEHICLES,
					layer.color,
					caption
				)
			);
		}
		for (const line of motion.current.keys()) {
			if (!seenLines.has(line)) {
				motion.current.delete(line);
			}
		}
		return all.length === 0 ? NO_MARKERS : all;
	}, [layers, layerVehicles, caption]);

	const everyMapFailed =
		mapQueries.length > 0 && mapQueries.every((query) => query.isError);
	const mapRetry = useCallback(() => {
		for (const query of mapQueries) {
			query.refetch();
		}
	}, [mapQueries]);

	return {
		live,
		mapRetry: everyMapFailed ? mapRetry : null,
		markers,
		now,
		rows,
		updatedAt,
	};
}
