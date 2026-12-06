import type { BusLeg, Leg, Route, SubwayLeg } from "@Betro/commute/plan";
import { useQueries } from "@tanstack/react-query";
import Storage from "expo-sqlite/kv-store";
import { useEffect, useMemo, useRef, useState } from "react";

import type {
	ActiveSessionView,
	SessionRouteView,
} from "@/lib/commute/session-client";
import { useActiveSession } from "@/lib/commute/use-active-session";
import type { Place } from "@/lib/places/places";
import { usePreferences } from "@/lib/preferences/use-preferences";
import { serverClient } from "@/lib/server/app-server";

import { appMotionMetrics } from "./app-motion-metrics";
import { appWatchRegistry } from "./app-watch-registry";
import { type EstimatedMode, estimatedModeOf } from "./estimated-mode";
import { legSpanM } from "./leg-span";
import {
	allLinesHidden,
	boardedVehicleId,
	busVehiclesForLeg,
	subwayBranchForLeg,
	subwayVehiclesForLeg,
	vehicleRouteKey,
} from "./leg-vehicles";
import {
	type BusMap,
	type BusSnapshot,
	type BusSnapshotVehicle,
	createMapRefCache,
	fetchBusMap,
	fetchSnapshot,
	fetchSubwayMap,
	loadCachedRef,
	postRouteView,
	type RouteView,
	type SubwayMap,
	type SubwaySnapshot,
	type SubwaySnapshotVehicle,
} from "./map-client";
import {
	type BusTrack,
	busTrackPoint,
	createBusTrack,
	createSubwayTrack,
	type MotionState,
	observe,
	pointAlong,
	positionAt,
	type SubwayTrack,
	subwayTrackPoint,
	type TrackPoint,
} from "./motion";
import { createPoller } from "./polling";
import {
	type MapLegFlags,
	mapLegFlags,
	snapshotKinds,
	watchRefsOf,
} from "./regional-legs";
import {
	fetchScheduledTrains,
	type ScheduledTrains,
	scheduledVehicles,
} from "./scheduled-trains";
import type { MapSelection } from "./selection";
import { viewFromSession } from "./session-view";
import { useMapVisible } from "./use-map-visible";

/** 스냅샷 폴링 간격. 서버 `max-age=10`과 맞춘다. */
export const SNAPSHOT_INTERVAL_MS = 10_000;
/** 관측 요청 registry에서 지도 화면의 몫. */
const MAP_WATCH_OWNER = "map";
/** 경로 보기 간격. */
const ROUTE_VIEW_INTERVAL_MS = 15_000;
/** 시간표 추정 모드에서 시간표 열차를 받는 간격. 서버 `max-age=15`와 맞춘다. */
const SCHEDULED_INTERVAL_MS = 15_000;
/** 마커 위치를 다시 계산하는 간격. */
export const RENDER_TICK_MS = 1000;
/** 참조 데이터(노선 선, 정류장)는 하루 단위로 바뀐다. */
export const MAP_REF_STALE_MS = 10 * 60 * 1000;

const mapRefCache = createMapRefCache(Storage);

export interface RenderVehicle {
	/** 1초마다 계산한 표시 위치의 진행 방향. */
	bearing: number;
	/** 시간표 위치 열차(14, `scheduled:<tripId>`). 실시간 관측이 아니어서 흐리게 그리고 시트는 "시간표 추정"이다. */
	estimated?: true;
	id: string;
	kind: "bus" | "subway";
	lastSeenAt: number;
	/** 1초마다 계산한 표시 위치. 프레임마다 다시 계산하려면 `motion`과 `MapLeg.track.shape`를 쓴다. */
	latitude: number;
	legIndex: number;
	longitude: number;
	/** 차량 움직임 상태. `positionAt(motion, now)`와 `pointAlong(track.shape, …)`으로 프레임마다 위치를 낸다. */
	motion: MotionState;
	observedAt: number;
	/** 마지막 관측 위치(움직임 보정 없이). `smoothVehicleMotion`이 꺼졌을 때 여기로 바로 옮긴다. */
	observedPosition: { bearing: number; latitude: number; longitude: number };
	/** 버스는 `sectOrd`, 지하철은 역 `statnId`에 해당하는 순번. 모르면 null. */
	positionSeq: number | null;
	/** 지하철 역 ID(`statnId`)와 진입·도착 상태. 버스는 null. */
	statnId: string | null;
	status: SubwaySnapshotVehicle["status"];
}

export interface MapLeg {
	/** 승차·하차 위치(선 시작에서 잰 미터). 선에서 이 사이를 진하게 그린다. 모르면 null. */
	alightM: number | null;
	boardM: number | null;
	leg: Leg;
	/** 이 구간 노선의 참조 지도와 거리 선. 받기 전이거나 못 받았으면 null. */
	map: BusMap | SubwayMap | null;
	/** 이 구간 노선에 실시간 정보가 연결되어 있는가. 경기·인천 노선은 false이고 선과 정류장만 있다. */
	realtime: boolean;
	shape: [number, number][];
	showVehicles: boolean;
	track: BusTrack | SubwayTrack | null;
	vehicles: RenderVehicle[];
}

export interface MapData {
	allHidden: boolean;
	/** 이 경로가 보는 지하철·서울 버스의 시간표 추정 모드(14). 1초 시계로 다시 센다. */
	estimatedMode: EstimatedMode;
	legs: MapLeg[];
	route: Route | null;
	smoothVehicleMotion: boolean;
	source: "session" | "route-view";
	view: RouteView | null;
}

type SubwayBranch = SubwayMap["branches"][number];

type LegTrack =
	| { kind: "bus"; map: BusMap; track: BusTrack }
	| {
			branch: SubwayBranch;
			kind: "subway";
			map: SubwayMap;
			track: SubwayTrack;
	  };

interface Snapshots {
	bus: BusSnapshot | null;
	subway: SubwaySnapshot | null;
}

/** 스냅샷 전의 빈 값. 렌더마다 새 배열이 되지 않게 모듈에 둔다. */
const NO_STOPPED_SOURCES: BusSnapshot["stoppedSources"] = [];
/** 시간표 열차를 받기 전이거나 추정 모드가 아닐 때의 빈 값. */
const NO_SCHEDULED: ReadonlyMap<string, ScheduledTrains> = new Map();

type RefMap = BusMap | SubwayMap | null;

/** 참조 지도를 고르는 값. 노선 ref(`seoul-subway:line2`)와 종류다. */
export interface MapLineRef {
	line: string;
	mode: Leg["mode"];
}

export function refKey(leg: MapLineRef): string {
	return `${leg.mode}:${leg.line}`;
}

/** 기기 저장본을 먼저 읽고 서버 ETag로 바뀐 때만 다시 받는다. 받지 못하고 저장본도 없으면 던져 다시 시도하게 한다. */
export function loadRefMap(leg: MapLineRef): Promise<BusMap | SubwayMap> {
	if (leg.mode === "bus") {
		// 출처 접두사가 붙은 전체 노선 ID를 보낸다. 서버가 서울·경기·인천을 접두사로 가른다.
		return loadCachedRef<BusMap>(mapRefCache, refKey(leg), (etag) =>
			fetchBusMap(serverClient, leg.line, etag)
		);
	}
	const bareLine = leg.line.slice(leg.line.indexOf(":") + 1);
	return loadCachedRef<SubwayMap>(mapRefCache, refKey(leg), (etag) =>
		fetchSubwayMap(serverClient, bareLine, etag)
	);
}

/**
 * 지하철 노선 참조 지도 쿼리. 지도 탭(근처 노선)·역 상세·즐겨찾기가 같은 캐시 칸을 써서 노선마다 한 번만 받는다.
 * 키는 `useMapData`의 구간 지도(`["map", "ref", refKey(leg)]`)와 같다.
 */
export function subwayRefMapQuery(line: string) {
	return {
		queryFn: () => loadRefMap({ line, mode: "subway" }) as Promise<SubwayMap>,
		queryKey: ["map", "ref", refKey({ line, mode: "subway" })],
		staleTime: MAP_REF_STALE_MS,
	};
}

function buildLegTrack(leg: Leg, map: RefMap): LegTrack | null {
	if (map === null) {
		return null;
	}
	if (leg.mode === "bus") {
		const busMap = map as BusMap;
		const track = createBusTrack(busMap);
		return track === null ? null : { kind: "bus", map: busMap, track };
	}
	const subwayMap = map as SubwayMap;
	const branch = subwayBranchForLeg(leg, subwayMap);
	const track = branch === null ? null : createSubwayTrack(branch);
	return track === null || branch === null
		? null
		: { branch, kind: "subway", map: subwayMap, track };
}

function activeSessionFor(
	place: Place | null,
	route: Route | null,
	session: ActiveSessionView | null
): SessionRouteView | null {
	if (place === null || route === null || session === null) {
		return null;
	}
	if (session.planId !== place.plan.planId) {
		return null;
	}
	return session.routes.find((entry) => entry.rank === route.rank) ?? null;
}

function trackPointFor(
	legTrack: LegTrack,
	vehicle: BusSnapshotVehicle | SubwaySnapshotVehicle
): TrackPoint | null {
	if (legTrack.kind === "bus") {
		return busTrackPoint(legTrack.track, vehicle as BusSnapshotVehicle);
	}
	return subwayTrackPoint(legTrack.track, vehicle as SubwaySnapshotVehicle);
}

function vehicleIdOf(vehicle: BusSnapshotVehicle | SubwaySnapshotVehicle) {
	return "vehId" in vehicle ? vehicle.vehId : vehicle.rawTrainNo;
}

function legVehicles(
	leg: Leg,
	legTrack: LegTrack,
	snapshots: Snapshots,
	boardedId: string | null
): (BusSnapshotVehicle | SubwaySnapshotVehicle)[] {
	if (leg.mode === "bus" && legTrack.kind === "bus") {
		return busVehiclesForLeg(
			leg as BusLeg,
			snapshots.bus?.vehicles ?? [],
			boardedId,
			legTrack.map
		);
	}
	if (leg.mode === "subway" && legTrack.kind === "subway") {
		return subwayVehiclesForLeg(
			leg as SubwayLeg,
			snapshots.subway?.vehicles ?? [],
			legTrack.map,
			boardedId
		);
	}
	return [];
}

function positionSeqOf(
	legTrack: LegTrack,
	vehicle: BusSnapshotVehicle | SubwaySnapshotVehicle
): number | null {
	if (legTrack.kind === "bus") {
		return (vehicle as BusSnapshotVehicle).sectOrd;
	}
	const { statnId } = vehicle as SubwaySnapshotVehicle;
	if (statnId === null) {
		return null;
	}
	const stop = `seoul-subway:${statnId}`;
	return (
		legTrack.branch.stations.find((station) => station.stop === stop)?.seq ??
		null
	);
}

/** 탑승이 판정된 구간만 차량 하나로 좁힌다. 그 밖에는 다가오는 차량을 모두 그린다. */
function boardedFor(
	route: Route | null,
	sessionRoute: SessionRouteView | null,
	session: ActiveSessionView | null,
	legIndex: number
): string | null {
	if (route === null || sessionRoute === null || session === null) {
		return null;
	}
	return boardedVehicleId({
		currentLegIndex: session.content.legIndex,
		legIndex,
		rank: route.rank,
		stage: session.content.stage,
		vehicleId: sessionRoute.legVehicleIds[legIndex] ?? null,
	});
}

function renderVehicle(
	legTrack: LegTrack,
	vehicle: BusSnapshotVehicle | SubwaySnapshotVehicle,
	legIndex: number,
	state: MotionState,
	nowMs: number
): RenderVehicle | null {
	const at = pointAlong(legTrack.track.shape, positionAt(state, nowMs));
	const observed = pointAlong(legTrack.track.shape, state.observedDistanceM);
	if (at === null || observed === null) {
		return null;
	}
	const subway = "rawTrainNo" in vehicle ? vehicle : null;
	return {
		bearing: at.bearing,
		id: vehicleIdOf(vehicle),
		kind: legTrack.kind,
		lastSeenAt: vehicle.lastSeenAt,
		latitude: at.latitude,
		legIndex,
		longitude: at.longitude,
		motion: state,
		observedAt: vehicle.observedAt,
		observedPosition: observed,
		positionSeq: positionSeqOf(legTrack, vehicle),
		statnId: subway?.statnId ?? null,
		status: subway?.status ?? null,
	};
}

/**
 * 시간표 추정 모드에서 이 구간에 그릴 시간표 열차(14, 스펙 5.8). 그 노선에 실시간 스냅샷 열차가 하나라도 있으면
 * 두 가지를 섞지 않도록 그리지 않는다. 탑승한 열차로 좁힌 구간도 시간표 열차는 어느 것인지 몰라 그리지 않는다.
 */
function scheduledForLeg(
	leg: Leg,
	legTrack: LegTrack,
	legIndex: number,
	args: Pick<RenderLegArgs, "boardedId" | "scheduled" | "snapshots">
): RenderVehicle[] {
	const scheduled = args.scheduled.get(leg.line);
	if (
		scheduled === undefined ||
		args.boardedId !== null ||
		leg.mode !== "subway" ||
		legTrack.kind !== "subway"
	) {
		return [];
	}
	const lineKey = leg.line.slice(leg.line.indexOf(":") + 1);
	const live = (args.snapshots.subway?.vehicles ?? []).some(
		(vehicle) => vehicle.lineKey === lineKey
	);
	return live
		? []
		: scheduledVehicles(
				scheduled.trains,
				leg as SubwayLeg,
				legTrack.map,
				legIndex,
				scheduled.generatedAt
			);
}

interface RenderLegArgs {
	boardedId: string | null;
	leg: Leg;
	legIndex: number;
	legTrack: LegTrack | null;
	motionStates: ReadonlyMap<string, MotionState>;
	nowMs: number;
	realtime: boolean;
	/** 시간표 추정 모드일 때만 채운 노선별 시간표 열차. 아니면 비어 있다. */
	scheduled: ReadonlyMap<string, ScheduledTrains>;
	showVehicles: boolean;
	snapshots: Snapshots;
}

function renderLeg(args: RenderLegArgs): MapLeg {
	const { boardedId, leg, legIndex, legTrack, nowMs, realtime, showVehicles } =
		args;
	const vehicles: RenderVehicle[] = [];
	if (showVehicles && legTrack !== null) {
		for (const vehicle of legVehicles(
			leg,
			legTrack,
			args.snapshots,
			boardedId
		)) {
			const state = args.motionStates.get(
				`${legIndex}:${vehicleIdOf(vehicle)}`
			);
			const rendered =
				state === undefined
					? null
					: renderVehicle(legTrack, vehicle, legIndex, state, nowMs);
			if (rendered !== null) {
				vehicles.push(rendered);
			}
		}
		vehicles.push(...scheduledForLeg(leg, legTrack, legIndex, args));
	}
	return {
		...legSpanM(leg, legTrack),
		leg,
		map: legTrack?.map ?? null,
		realtime,
		shape: trackShape(legTrack),
		showVehicles,
		track: legTrack?.track ?? null,
		vehicles,
	};
}

/** 지도가 차량을 그리는 서울 버스 노선의 맨 ID. 지역 노선은 `stoppedSources`로 따로 다룬다. */
function seoulBusRouteIds(legs: readonly MapLegFlags[]): string[] {
	const ids = legs
		.filter(
			({ leg, showVehicles }) =>
				showVehicles && leg.mode === "bus" && leg.line.startsWith("seoul-bus:")
		)
		.map(({ leg }) => vehicleRouteKey(leg.line));
	return [...new Set(ids)];
}

function trackShape(legTrack: LegTrack | null): [number, number][] {
	return legTrack === null ? [] : [...legTrack.track.shape];
}

/**
 * 시간표 추정 모드일 때만 그 노선들의 시간표 열차를 15초마다 받는다. 모드가 꺼지면 받은 값을 버린다.
 * 노선 ref만 보내고 위치는 보내지 않는다.
 */
function useScheduledTrains(
	enabled: boolean,
	lines: readonly string[]
): ReadonlyMap<string, ScheduledTrains> {
	const [byLine, setByLine] =
		useState<ReadonlyMap<string, ScheduledTrains>>(NO_SCHEDULED);
	const linesKey = lines.join(",");
	// biome-ignore lint/correctness/useExhaustiveDependencies: 모드가 바뀌거나 노선이 바뀌면 받아 둔 열차를 버린다.
	useEffect(() => {
		setByLine(NO_SCHEDULED);
	}, [enabled, linesKey]);
	useVisiblePoll(
		enabled && lines.length > 0,
		`scheduled:${linesKey}`,
		SCHEDULED_INTERVAL_MS,
		async () => {
			const results = await Promise.all(
				lines.map(
					async (line) =>
						[line, await fetchScheduledTrains(serverClient, line)] as const
				)
			);
			setByLine((previous) => {
				const next = new Map(previous);
				for (const [line, result] of results) {
					if (result.ok) {
						next.set(line, result.value);
					}
				}
				return next;
			});
		}
	);
	return enabled ? byLine : NO_SCHEDULED;
}

/** 차량을 그리는 지하철 구간의 노선 ref. 시간표 열차를 받을 노선이다. */
function subwayLinesOf(legs: readonly MapLegFlags[]): string[] {
	const lines = legs
		.filter(({ leg, showVehicles }) => showVehicles && leg.mode === "subway")
		.map(({ leg }) => leg.line);
	return [...new Set(lines)];
}

/** 보일 때만 폴링하는 하트비트·스냅샷·경로 보기를 묶는다. 위치는 서버에 보내지 않고 노선 ref만 보낸다. */
export function useVisiblePoll(
	visible: boolean,
	key: string,
	intervalMs: number,
	run: () => Promise<void>
): void {
	const runRef = useRef(run);
	runRef.current = run;
	// biome-ignore lint/correctness/useExhaustiveDependencies: key가 바뀔 때만 폴러를 새로 만든다. run은 ref로 읽는다.
	useEffect(() => {
		const poller = createPoller({
			intervalMs,
			now: Date.now,
			run: () => runRef.current(),
			schedule: (fn, ms) => {
				const timer = setTimeout(fn, ms);
				return () => clearTimeout(timer);
			},
		});
		poller.setVisible(visible);
		return () => poller.dispose();
	}, [visible, key, intervalMs]);
}

export function useMapData(
	selection: MapSelection | null,
	places: readonly Place[]
): MapData {
	const visible = useMapVisible();
	const [preferences] = usePreferences();
	const { state: sessionState } = useActiveSession();

	const place =
		places.find((candidate) => candidate.id === selection?.placeId) ?? null;
	const route =
		place?.plan.routes.find(
			(candidate) => candidate.rank === selection?.rank
		) ?? null;
	const session = sessionState?.session ?? null;
	const sessionRoute = activeSessionFor(place, route, session);
	const source = sessionRoute === null ? "route-view" : "session";
	const hiddenLines = preferences.hiddenMapLines;

	// 스냅샷. 차량을 보일 구간이 있는 종류만 받는다.
	const [snapshots, setSnapshots] = useState<Snapshots>({
		bus: null,
		subway: null,
	});
	const stoppedSources = snapshots.bus?.stoppedSources ?? NO_STOPPED_SOURCES;

	const legsWithFlags = useMemo(
		() =>
			route === null ? [] : mapLegFlags(route, hiddenLines, stoppedSources),
		[route, hiddenLines, stoppedSources]
	);
	const allHidden = route !== null && allLinesHidden(route, hiddenLines);

	const refQueries = useQueries({
		queries: legsWithFlags.map(({ leg }) => ({
			queryFn: () => loadRefMap(leg),
			queryKey: ["map", "ref", refKey(leg)],
			staleTime: MAP_REF_STALE_MS,
		})),
	});
	const refMaps = refQueries.map((query) => query.data ?? null);
	const refDataKey = refQueries.map((query) => query.dataUpdatedAt).join(",");
	// biome-ignore lint/correctness/useExhaustiveDependencies: refMaps는 매 렌더 새 배열이라 갱신 시각(refDataKey)을 키로 쓴다.
	const legTracks = useMemo(
		() =>
			legsWithFlags.map(({ leg }, index) =>
				buildLegTrack(leg, refMaps[index] ?? null)
			),
		[legsWithFlags, refDataKey]
	);

	// 경로 보기. 세션이 따르는 경로면 세션 값을 쓴다(지도 설계 4.6).
	const [routeView, setRouteView] = useState<RouteView | null>(null);
	const routeKey = route === null ? "" : JSON.stringify(route);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 경로가 바뀌면 이전 경로의 보기를 버린다.
	useEffect(() => {
		setRouteView(null);
	}, [routeKey]);
	useVisiblePoll(
		visible && route !== null && source === "route-view",
		`route-view:${routeKey}`,
		ROUTE_VIEW_INTERVAL_MS,
		async () => {
			if (route === null) {
				return;
			}
			const result = await postRouteView(serverClient, route);
			if (result.ok) {
				setRouteView(result.value);
			}
		}
	);
	const view = useMemo(() => {
		if (route === null) {
			return null;
		}
		if (sessionRoute !== null && session !== null) {
			return viewFromSession(route, sessionRoute, session.content);
		}
		return routeView;
	}, [route, sessionRoute, session, routeView]);

	// 관측 요청. 이 경로 버스 노선의 서울·경기·인천 ref(`seoul-bus:`·`gbis:`·`tago:`)를 보낸다.
	// 보내기와 하트비트는 registry가 맡는다. 지도는 보이는 동안 claim, 가려지면 release만 한다.
	const watchRefs = useMemo(
		() => (route === null ? [] : watchRefsOf(route)),
		[route]
	);
	const watchKey = watchRefs.join(",");
	// biome-ignore lint/correctness/useExhaustiveDependencies: watchRefs는 경로마다 새 배열이라 내용(watchKey)을 키로 쓴다.
	useEffect(() => {
		// 경로가 바뀔 때 release 뒤 claim하면 빈 목록이 먼저 나가므로, cleanup에서 release하지 않고 바로 claim으로 바꾼다.
		if (visible && watchRefs.length > 0) {
			appWatchRegistry.claim(MAP_WATCH_OWNER, watchRefs);
		} else {
			appWatchRegistry.release(MAP_WATCH_OWNER);
		}
	}, [visible, watchKey]);
	useEffect(() => () => appWatchRegistry.release(MAP_WATCH_OWNER), []);

	const etags = useRef<{ bus: string | null; subway: string | null }>({
		bus: null,
		subway: null,
	});
	// 멈춘 출처와 무관하게 구한다. 멈춘 구간만 남아도 스냅샷을 받아야 멈춤이 풀린 걸 안다.
	const kinds = useMemo(
		() => (route === null ? [] : snapshotKinds(route, hiddenLines)),
		[route, hiddenLines]
	);
	useVisiblePoll(
		visible && kinds.length > 0,
		`snapshot:${kinds.join(",")}`,
		SNAPSHOT_INTERVAL_MS,
		async () => {
			await Promise.all(
				kinds.map(async (kind) => {
					const result = await fetchSnapshot(
						serverClient,
						kind,
						etags.current[kind]
					);
					if (!result.ok || result.value === "not-modified") {
						return;
					}
					etags.current[kind] = result.value.etag;
					const { snapshot } = result.value;
					setSnapshots((previous) => ({ ...previous, [kind]: snapshot }));
				})
			);
		}
	);

	// 관측이 들어오면 차량별 움직임을 이어 간다. 7.2 지표는 상태가 바뀐 갱신만 센다.
	const motion = useRef(new Map<string, MotionState>());
	const [motionVersion, setMotionVersion] = useState(0);
	useEffect(() => {
		const seen = new Set<string>();
		legsWithFlags.forEach(({ leg, showVehicles }, legIndex) => {
			const legTrack = legTracks[legIndex];
			if (!(showVehicles && legTrack)) {
				return;
			}
			const boarded = boardedFor(route, sessionRoute, session, legIndex);
			for (const vehicle of legVehicles(leg, legTrack, snapshots, boarded)) {
				const key = `${legIndex}:${vehicleIdOf(vehicle)}`;
				seen.add(key);
				const point = trackPointFor(legTrack, vehicle);
				if (point === null) {
					continue;
				}
				const previous = motion.current.get(key) ?? null;
				const next = observe(previous, point, Date.now());
				if (next.state !== previous) {
					motion.current.set(key, next.state);
					appMotionMetrics.record(next.violation);
				}
			}
		});
		// 다른 경로로 바뀌거나 스냅샷에서 빠진 차량은 상태를 버린다. 관측이 빠졌을 때는 마지막 자리에 머문다.
		for (const key of motion.current.keys()) {
			if (!seen.has(key)) {
				motion.current.delete(key);
			}
		}
		setMotionVersion((value) => value + 1);
	}, [snapshots, legTracks, legsWithFlags, route, sessionRoute, session]);

	// 보이는 동안 1초마다 위치를 다시 계산한다.
	const [nowMs, setNowMs] = useState(Date.now);
	useEffect(() => {
		if (!visible) {
			return;
		}
		setNowMs(Date.now());
		const timer = setInterval(() => setNowMs(Date.now()), RENDER_TICK_MS);
		return () => clearInterval(timer);
	}, [visible]);

	// 시간표 추정 모드. 경로가 바뀌어도 스냅샷 상태는 남으므로, 이 경로가 차량을 그리는 종류의 스냅샷만 본다.
	const busRouteIds = useMemo(
		() => seoulBusRouteIds(legsWithFlags),
		[legsWithFlags]
	);
	const mode = estimatedModeOf({
		bus: busRouteIds.length > 0 ? snapshots.bus : null,
		busRouteIds,
		now: nowMs,
		subway: kinds.includes("subway") ? snapshots.subway : null,
	});
	// 1초마다 새 객체가 되지 않게 두 값이 바뀔 때만 만든다.
	const estimatedMode = useMemo<EstimatedMode>(
		() => ({ bus: mode.bus, subway: mode.subway }),
		[mode.bus, mode.subway]
	);
	const scheduledLines = useMemo(
		() => subwayLinesOf(legsWithFlags),
		[legsWithFlags]
	);
	const scheduled = useScheduledTrains(
		visible && estimatedMode.subway,
		scheduledLines
	);

	// biome-ignore lint/correctness/useExhaustiveDependencies: motionVersion이 ref 안 상태의 변경을 알린다.
	const legs = useMemo<MapLeg[]>(
		() =>
			legsWithFlags.map(({ leg, realtime, showVehicles }, legIndex) =>
				renderLeg({
					boardedId: boardedFor(route, sessionRoute, session, legIndex),
					leg,
					legIndex,
					legTrack: legTracks[legIndex] ?? null,
					motionStates: motion.current,
					nowMs,
					realtime,
					scheduled,
					showVehicles,
					snapshots,
				})
			),
		[
			legsWithFlags,
			legTracks,
			scheduled,
			snapshots,
			route,
			sessionRoute,
			session,
			nowMs,
			motionVersion,
		]
	);

	return {
		allHidden,
		estimatedMode,
		legs,
		route,
		smoothVehicleMotion: preferences.smoothVehicleMotion,
		source,
		view,
	};
}
