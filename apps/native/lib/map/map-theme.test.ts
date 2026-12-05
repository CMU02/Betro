import { describe, expect, test } from "bun:test";

import { mapThemeProps } from "./map-theme";

describe("mapThemeProps", () => {
	test("다크 모드에 커스텀 스타일이 없으면 야간 모드와 내비 지도를 쓴다", () => {
		expect(mapThemeProps(true)).toEqual({
			isNightModeEnabled: true,
			mapType: "Navi",
		});
		expect(mapThemeProps(true, "")).toEqual({
			isNightModeEnabled: true,
			mapType: "Navi",
		});
	});

	test("다크 모드에 커스텀 스타일이 있으면 기본 지도 위에 그 스타일을 쓴다", () => {
		expect(mapThemeProps(true, "style-dark")).toEqual({
			customStyleId: "style-dark",
			isNightModeEnabled: false,
			mapType: "Basic",
		});
	});

	test("라이트 모드면 커스텀 스타일과 상관없이 기본 지도를 쓴다", () => {
		expect(mapThemeProps(false)).toEqual({
			isNightModeEnabled: false,
			mapType: "Basic",
		});
		expect(mapThemeProps(false, "style-dark")).toEqual({
			isNightModeEnabled: false,
			mapType: "Basic",
		});
	});
});
