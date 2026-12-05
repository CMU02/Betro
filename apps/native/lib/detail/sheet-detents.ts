export type DetentName = "collapsed" | "medium" | "full";

/** 각 단계에서 시트 윗변의 y(pt, 화면 위에서부터) */
export interface SheetDetents {
	collapsed: number;
	full: number;
	medium: number;
}

// 펼침 단계에서 상단 인셋 아래로 남기는 지도 여백
const FULL_GAP = 58;
const MEDIUM_RATIO = 0.55;
// 접힘 단계에서 보이는 시트 높이
const COLLAPSED_HEIGHT = 176;
// 중간 단계가 접힘 단계에 붙지 않게 하는 최소 간격
const MIN_MEDIUM_GAP = 120;
// 이 속도(pt/s) 이상이면 가까운 단계 대신 진행 방향의 다음 단계로 가요
const FLING_VELOCITY = 500;

export const sheetDetents = ({
	screenHeight,
	topInset,
}: {
	screenHeight: number;
	topInset: number;
	bottomInset: number;
}): SheetDetents => {
	const collapsed = screenHeight - COLLAPSED_HEIGHT;
	const medium = Math.min(
		Math.floor(screenHeight * MEDIUM_RATIO),
		collapsed - MIN_MEDIUM_GAP
	);
	return { collapsed, full: topInset + FULL_GAP, medium };
};

// 위(full)에서 아래(collapsed) 순서
const ORDER: readonly DetentName[] = ["full", "medium", "collapsed"];
// 아래에서 위 순서
const ORDER_UP: readonly DetentName[] = ["collapsed", "medium", "full"];

export const snapDetent = ({
	y,
	velocityY,
	detents,
}: {
	y: number;
	velocityY: number;
	detents: SheetDetents;
}): DetentName => {
	if (velocityY >= FLING_VELOCITY) {
		// 지금 위치보다 아래에 있는 첫 단계, 없으면 마지막 단계
		for (const name of ORDER) {
			if (detents[name] > y) {
				return name;
			}
		}
		return "collapsed";
	}
	if (velocityY <= -FLING_VELOCITY) {
		// 지금 위치보다 위에 있는 첫 단계, 없으면 첫 단계
		for (const name of ORDER_UP) {
			if (detents[name] < y) {
				return name;
			}
		}
		return "full";
	}
	let nearest: DetentName = "full";
	for (const name of ORDER) {
		if (Math.abs(detents[name] - y) < Math.abs(detents[nearest] - y)) {
			nearest = name;
		}
	}
	return nearest;
};

/** 손잡이를 누를 때 가는 다음 단계. 접힘 → 중간 → 펼침 → 접힘 순서로 돌아요. */
export const nextDetent = (current: DetentName): DetentName => {
	if (current === "collapsed") {
		return "medium";
	}
	return current === "medium" ? "full" : "collapsed";
};
