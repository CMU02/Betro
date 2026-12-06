import { describe, expect, it } from "bun:test";

import type { NearbyTrain } from "@/lib/map/use-nearby-trains";
import type { StationViewDirection } from "./detail-client";
import {
	stationEndedBody,
	stationLinePaths,
	stationMapTrains,
	stationServiceEnded,
	stationSummary,
} from "./station-map-model";
import type { StationDirectionRow } from "./station-model";

const train = (trainNo: string, line = "2"): NearbyTrain => ({
	id: `${line}:up:${trainNo}`,
	line,
	motion: {
		anchorAt: 0,
		catchUpM: 0,
		ceilingM: null,
		lastObservedAt: 0,
		observedDistanceM: 0,
		shownDistanceM: 0,
		speedMps: 0,
	},
	observedPosition: { bearing: 0, latitude: 37.5, longitude: 127 },
	shape: [],
	trainNo,
});

const direction = (
	key: "up" | "down",
	directionLabel: string,
	rows: { text: string; trainNo: string | null }[]
): StationDirectionRow => ({
	directionLabel,
	firstLabel: null,
	key,
	lastLabel: null,
	rows: rows.map((row, index) => ({
		key: `${key}-${index}`,
		status: { kind: "live", text: row.text },
		trainNo: row.trainNo,
	})),
});

describe("stationMapTrains", () => {
	const directions = [
		direction("up", "성수 방면 (내선)", [
			{ text: "2분 14초", trainNo: "2241" },
			{ text: "8분", trainNo: null },
		]),
		direction("down", "신도림 방면 (외선)", [{ text: "6분", trainNo: "2290" }]),
	];

	it("keeps only trains on the line that match an arrival row", () => {
		const result = stationMapTrains(
			[train("2241"), train("2290"), train("9999"), train("2241", "3")],
			"2",
			directions
		);
		expect(result.map((entry) => entry.train.trainNo)).toEqual([
			"2241",
			"2290",
		]);
		expect(result.map((entry) => entry.caption)).toEqual([
			"2241 · 2분 14초",
			"2290 · 6분",
		]);
	});

	it("never matches rows without a train number", () => {
		expect(stationMapTrains([train("")], "2", directions)).toEqual([]);
	});

	it("uses the first match when several directions list the same train", () => {
		const dup = [
			direction("up", "A", [{ text: "1분", trainNo: "1" }]),
			direction("down", "B", [{ text: "9분", trainNo: "1" }]),
		];
		const result = stationMapTrains([train("1")], "2", dup);
		expect(result).toHaveLength(1);
		expect(result[0]?.caption).toBe("1 · 1분");
	});
});

describe("stationSummary", () => {
	it("joins the first row of each direction with a slash", () => {
		expect(
			stationSummary([
				direction("up", "성수 방면 (내선)", [
					{ text: "2분 14초", trainNo: "2241" },
					{ text: "8분", trainNo: "1" },
				]),
				direction("down", "신도림 방면 (외선)", [
					{ text: "6분", trainNo: null },
				]),
			])
		).toBe("성수 방면 (내선) 2분 14초 / 신도림 방면 (외선) 6분");
	});

	it("keeps a dot inside a direction label apart from the joiner", () => {
		expect(
			stationSummary([
				direction("up", "내선순환 · 교대 방면", [
					{ text: "4분", trainNo: null },
				]),
				direction("down", "외선순환 · 역삼 방면", [
					{ text: "3분", trainNo: null },
				]),
			])
		).toBe("내선순환 · 교대 방면 4분 / 외선순환 · 역삼 방면 3분");
	});

	it("skips directions without rows", () => {
		expect(
			stationSummary([
				direction("up", "성수 방면", []),
				direction("down", "신도림 방면", [{ text: "6분", trainNo: null }]),
			])
		).toBe("신도림 방면 6분");
	});

	it("falls back when nothing arrives", () => {
		expect(stationSummary([direction("up", "성수 방면", [])])).toBe(
			"곧 도착하는 열차 정보가 없어요"
		);
	});
});

describe("stationServiceEnded", () => {
	const NOW = 1000;
	const view = (
		approaching: number,
		headwayMs: number | null,
		lastAt: number | null
	): StationViewDirection => ({
		approaching: Array.from({ length: approaching }, (_, index) => ({
			etaAt: 1,
			method: null,
			stopsAway: null,
			vehicleId: `v${index}`,
		})),
		direction: "up",
		etaState: "live",
		firstAt: null,
		headwayMs,
		lastAt,
	});

	it("is ended after the last train when nothing is coming", () => {
		expect(
			stationServiceEnded([view(0, null, 500), view(0, null, 900)], NOW)
		).toBe(true);
	});

	it("is not ended while a headway or train remains, or before the last train", () => {
		expect(
			stationServiceEnded([view(0, null, 500), view(0, 300_000, 500)], NOW)
		).toBe(false);
		expect(stationServiceEnded([view(1, null, 500)], NOW)).toBe(false);
		expect(stationServiceEnded([view(0, null, 5000)], NOW)).toBe(false);
		expect(stationServiceEnded([], NOW)).toBe(false);
	});

	it("treats a missing timetable as no data, not as ended", () => {
		expect(stationServiceEnded([view(0, null, null)], NOW)).toBe(false);
	});
});

describe("stationEndedBody", () => {
	it("joins each direction's first train", () => {
		const up = { ...direction("up", "성수 방면", []), firstLabel: "05:30" };
		const down = {
			...direction("down", "신도림 방면", []),
			firstLabel: "05:35",
		};
		expect(stationEndedBody([up, down])).toBe(
			"내일 첫차 성수 방면 05:30, 신도림 방면 05:35"
		);
	});
});

describe("stationLinePaths", () => {
	const path = (
		key: string,
		line: string,
		shape: [number, number][]
	): { key: string; line: string; shape: [number, number][] } => ({
		key,
		line,
		shape,
	});
	const short: [number, number][] = [
		[127, 37.5],
		[127.01, 37.5],
	];
	const long: [number, number][] = [
		[127, 37.5],
		[127.05, 37.5],
	];

	it("keeps every branch of the selected line", () => {
		const paths = [
			path("2:a", "2", short),
			path("2:b", "2", long),
			path("sb:a", "sb", short),
		];
		expect(
			stationLinePaths(paths, "2")
				.filter((entry) => entry.line === "2")
				.map((entry) => entry.key)
		).toEqual(["2:a", "2:b"]);
	});

	it("draws one path per other line, the longest", () => {
		const paths = [
			path("sb:a", "sb", short),
			path("sb:b", "sb", long),
			path("sb:c", "sb", short),
			path("2:a", "2", short),
			path("3:a", "3", short),
		];
		expect(
			stationLinePaths(paths, "2")
				.filter((entry) => entry.line !== "2")
				.map((entry) => entry.key)
		).toEqual(["sb:b", "3:a"]);
	});

	it("returns nothing for no paths", () => {
		expect(stationLinePaths([], "2")).toEqual([]);
	});
});
