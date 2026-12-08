import { describe, expect, it } from "bun:test";

import { WATCH_MAX } from "@/lib/map/watch-registry";
import type { BusRouteViewResponse, StopRoutes } from "./detail-client";
import {
	approachingVehicles,
	STOP_MAP_VEHICLES_PER_ROUTE,
	stopArrival,
	stopLiveRows,
	stopWatchLines,
} from "./stop-live";
import type { StopRouteRow } from "./stop-model";

const NOW = Date.UTC(2026, 11, 5, 3, 0);
const MIN = 60_000;

const route = (n: number, seq = 12): StopRoutes["routes"][number] => ({
	directionName: "강남역",
	firstBusMinute: 300,
	headwayMin: 8,
	lastBusMinute: 1380,
	line: `seoul-bus:${n}`,
	nextStopName: null,
	routeType: "3",
	seq,
	shortName: String(n),
});

const view = (
	vehicles: { etaAt: number | null; vehicleId?: string }[],
	etaState: "live" | "estimated" = "live",
	seq = 12
): BusRouteViewResponse => ({
	etaState,
	fetchedAt: NOW,
	headwayMs: null,
	route: { name: "n", routeType: "3", shortName: "1" },
	stops: [
		{
			seq,
			vehicles: vehicles.map((v, i) => ({
				etaAt: v.etaAt,
				plate: null,
				stopsAway: 2,
				vehicleId: v.vehicleId ?? `v${i}`,
			})),
		},
	],
});

const rowOf = (r: StopRoutes["routes"][number]): StopRouteRow => ({
	directionLabel: null,
	href: "/x",
	line: r.line,
	routeType: r.routeType,
	shortName: r.shortName,
	status: { kind: "estimated", text: "배차 8분" },
});

describe("stopWatchLines", () => {
	const routes = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => route(n));

	it("puts a favorite first and caps at WATCH_MAX", () => {
		const lines = stopWatchLines(routes, new Set(["seoul-bus:7"]));
		expect(lines).toHaveLength(WATCH_MAX);
		expect(lines[0]).toBe("seoul-bus:7");
		expect(lines.slice(1)).toEqual([
			"seoul-bus:1",
			"seoul-bus:2",
			"seoul-bus:3",
			"seoul-bus:4",
			"seoul-bus:5",
		]);
	});

	it("ignores favorites not passing the stop and dedupes", () => {
		const lines = stopWatchLines(
			[route(1), route(1), route(2)],
			new Set(["seoul-bus:99"])
		);
		expect(lines).toEqual(["seoul-bus:1", "seoul-bus:2"]);
	});
});

describe("stopArrival", () => {
	it("returns null when only past vehicles exist", () => {
		expect(stopArrival(view([{ etaAt: NOW - MIN }]), 12, NOW)).toBeNull();
	});

	it("picks the soonest future vehicle and skips null etaAt", () => {
		const result = stopArrival(
			view([
				{ etaAt: null, vehicleId: "a" },
				{ etaAt: NOW + 9 * MIN, vehicleId: "b" },
				{ etaAt: NOW + 3 * MIN, vehicleId: "c" },
			]),
			12,
			NOW
		);
		expect(result).toEqual({
			etaAt: NOW + 3 * MIN,
			stopsAway: 2,
			vehicleId: "c",
		});
	});

	it("returns null for an unknown seq", () => {
		expect(stopArrival(view([{ etaAt: NOW + MIN }]), 99, NOW)).toBeNull();
	});
});

describe("stopLiveRows", () => {
	const routes = [route(1), route(2)];
	const rows = routes.map(rowOf);

	it("keeps rows without a view as the same object", () => {
		const out = stopLiveRows(rows, routes, new Map(), NOW);
		expect(out[0]).toBe(rows[0]);
		expect(out[1]).toBe(rows[1]);
	});

	it("keeps the row when the view has no future arrival", () => {
		const views = new Map([["seoul-bus:1", view([{ etaAt: NOW - MIN }])]]);
		expect(stopLiveRows(rows, routes, views, NOW)[0]).toBe(rows[0]);
	});

	it("replaces status with a live ETA", () => {
		const views = new Map([["seoul-bus:1", view([{ etaAt: NOW + 5 * MIN }])]]);
		const out = stopLiveRows(rows, routes, views, NOW);
		expect(out[0]?.status?.kind).toBe("live");
		expect(out[0]?.status?.text).toContain("5");
		expect(out[0]?.line).toBe("seoul-bus:1");
		expect(out[1]).toBe(rows[1]);
	});

	it("marks estimated views as estimated", () => {
		const views = new Map([
			["seoul-bus:2", view([{ etaAt: NOW + 5 * MIN }], "estimated")],
		]);
		expect(stopLiveRows(rows, routes, views, NOW)[1]?.status?.kind).toBe(
			"estimated"
		);
	});
});

describe("approachingVehicles", () => {
	const bus = (vehId: string, sectOrd: number) => ({ sectOrd, vehId });
	const ids = (list: { vehId: string }[]) => list.map((entry) => entry.vehId);

	it("keeps only buses before the stop, nearest first", () => {
		expect(
			ids(
				approachingVehicles(
					[bus("far", 3), bus("passed", 15), bus("near", 11), bus("mid", 8)],
					12
				)
			)
		).toEqual(["near", "mid", "far"]);
	});

	it("drops a bus that has reached the stop (sectOrd equal to seq)", () => {
		expect(
			ids(approachingVehicles([bus("here", 12), bus("a", 11)], 12))
		).toEqual(["a"]);
	});

	it("caps each route at STOP_MAP_VEHICLES_PER_ROUTE", () => {
		const list = [1, 2, 3, 4, 5, 6].map((n) => bus(`v${n}`, n));
		const kept = approachingVehicles(list, 12);
		expect(kept).toHaveLength(STOP_MAP_VEHICLES_PER_ROUTE);
		expect(ids(kept)).toEqual(["v6", "v5", "v4"]);
	});

	it("keeps the bus that carries the next-arrival caption", () => {
		const arriving = view([
			{ etaAt: NOW + 2 * MIN, vehicleId: "next" },
			{ etaAt: NOW + 9 * MIN, vehicleId: "later" },
		]);
		const caption = stopArrival(arriving, 12, NOW)?.vehicleId;
		const kept = approachingVehicles(
			[
				bus("later", 6),
				bus("gone", 13),
				bus("next", 10),
				bus("x", 2),
				bus("y", 4),
			],
			12
		);
		expect(ids(kept)).toContain(caption as string);
	});

	it("does not reorder the input", () => {
		const list = [bus("a", 2), bus("b", 9)];
		approachingVehicles(list, 12);
		expect(ids(list)).toEqual(["a", "b"]);
	});
});
