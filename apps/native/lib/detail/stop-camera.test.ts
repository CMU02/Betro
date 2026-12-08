import { describe, expect, test } from "bun:test";

import { stopFitRegion } from "./stop-camera";

const STOP = { latitude: 37.5658, longitude: 126.9772 };
/** 위도 1도는 약 111.3km다. */
const LAT_PER_M = 1 / 111_320;

const north = (meters: number) => ({
	latitude: STOP.latitude + meters * LAT_PER_M,
	longitude: STOP.longitude,
});

describe("stopFitRegion", () => {
	test("다가오는 버스가 없으면 맞추지 않는다", () => {
		expect(stopFitRegion(STOP, [])).toBeNull();
	});

	test("버스가 모두 처음 화면 안(500m 이내)에 있으면 맞추지 않는다", () => {
		expect(stopFitRegion(STOP, [north(200), north(450)])).toBeNull();
	});

	test("멀리 있는 버스까지 들어오게 정류장을 가운데 둔 영역을 준다", () => {
		const region = stopFitRegion(STOP, [north(1500)]);
		expect(region).not.toBeNull();
		if (region === null) {
			return;
		}
		// 정류장이 가운데다.
		expect(region.latitude + region.latitudeDelta / 2).toBeCloseTo(
			STOP.latitude,
			6
		);
		expect(region.longitude + region.longitudeDelta / 2).toBeCloseTo(
			STOP.longitude,
			6
		);
		// 1.5km 북쪽 버스가 여백과 함께 들어온다.
		expect(region.latitude + region.latitudeDelta).toBeGreaterThan(
			north(1500).latitude
		);
	});

	test("가까운 세 대만 보고, 3km보다 먼 버스는 영역에 넣지 않는다", () => {
		const region = stopFitRegion(STOP, [
			north(800),
			north(900),
			north(1000),
			north(2500),
			north(6000),
		]);
		expect(region).not.toBeNull();
		if (region === null) {
			return;
		}
		expect(region.latitude + region.latitudeDelta).toBeGreaterThan(
			north(1000).latitude
		);
		expect(region.latitude + region.latitudeDelta).toBeLessThan(
			north(2500).latitude
		);
	});

	test("3km 안에 버스가 없으면 맞추지 않는다", () => {
		expect(stopFitRegion(STOP, [north(4000)])).toBeNull();
	});
});
