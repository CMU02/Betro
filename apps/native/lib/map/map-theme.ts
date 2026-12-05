/** 네이버 지도의 테마 값. `NaverMapView`에 그대로 펼쳐 넘긴다. */
export interface MapThemeProps {
	customStyleId?: string;
	isNightModeEnabled: boolean;
	mapType: "Basic" | "Navi";
}

/**
 * 지도 홈과 상세 화면 지도가 함께 쓰는 테마.
 * 다크 모드에 커스텀 스타일(네이버 Style Editor)이 있으면 기본 지도 위에 그 스타일을 쓴다.
 * 없으면 밝은 낮 지도가 보이지 않게 야간 모드와 내비 지도를 켠다(야간 모드는 내비 지도에서만 동작한다).
 */
export function mapThemeProps(
	isDark: boolean,
	darkStyleId: string | null = null
): MapThemeProps {
	if (!isDark) {
		return { isNightModeEnabled: false, mapType: "Basic" };
	}
	if (darkStyleId) {
		return {
			customStyleId: darkStyleId,
			isNightModeEnabled: false,
			mapType: "Basic",
		};
	}
	return { isNightModeEnabled: true, mapType: "Navi" };
}
