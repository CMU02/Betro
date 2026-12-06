import { describe, expect, test } from "bun:test";

import { mapThemeProps } from "./map-theme";

describe("mapThemeProps", () => {
	test("다크 모드에 커스텀 스타일이 없으면 야간 모드와 내비 지도를 쓴다", () => {
		expect(mapThemeProps(true)).toEqual({
			isLiteModeEnabled: false,
			isNightModeEnabled: true,
			mapType: "Navi",
		});
		expect(mapThemeProps(true, "")).toEqual({
			isLiteModeEnabled: false,
			isNightModeEnabled: true,
			mapType: "Navi",
		});
	});

	test("다크 모드에 커스텀 스타일이 있으면 기본 지도 위에 그 스타일을 쓴다", () => {
		expect(mapThemeProps(true, "style-dark")).toEqual({
			customStyleId: "style-dark",
			isLiteModeEnabled: false,
			isNightModeEnabled: false,
			mapType: "Basic",
		});
	});

	test("라이트 모드면 커스텀 스타일과 상관없이 기본 지도를 쓴다", () => {
		expect(mapThemeProps(false)).toEqual({
			isLiteModeEnabled: false,
			isNightModeEnabled: false,
			mapType: "Basic",
		});
		expect(mapThemeProps(false, "style-dark")).toEqual({
			isLiteModeEnabled: false,
			isNightModeEnabled: false,
			mapType: "Basic",
		});
	});

	test("지도 품질이 표준이면 라이트 모드(가벼운 지도)를 켠다", () => {
		expect(mapThemeProps(false, null, "standard")).toEqual({
			isLiteModeEnabled: true,
			isNightModeEnabled: false,
			mapType: "Basic",
		});
		expect(mapThemeProps(true, "style-dark", "standard")).toEqual({
			customStyleId: "style-dark",
			isLiteModeEnabled: true,
			isNightModeEnabled: false,
			mapType: "Basic",
		});
	});

	test("내비 야간 지도는 라이트 모드를 쓸 수 없으므로 표준이어도 끈다", () => {
		expect(mapThemeProps(true, null, "standard")).toEqual({
			isLiteModeEnabled: false,
			isNightModeEnabled: true,
			mapType: "Navi",
		});
	});
});
