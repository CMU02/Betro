import { describe, expect, it } from "bun:test";
import {
	nextDetent,
	type SheetDetents,
	sheetDetents,
	snapDetent,
} from "./sheet-detents";

const detents: SheetDetents = { collapsed: 676, full: 112, medium: 468 };

describe("sheetDetents", () => {
	it("시안 기준 화면에서 시안 값을 돌려줘요", () => {
		expect(
			sheetDetents({ bottomInset: 34, screenHeight: 852, topInset: 54 })
		).toEqual(detents);
	});

	it("짧은 화면에서도 단계 순서와 최소 간격을 지켜요", () => {
		const result = sheetDetents({
			bottomInset: 0,
			screenHeight: 667,
			topInset: 20,
		});
		expect(result.full).toBeLessThan(result.medium);
		expect(result.medium).toBeLessThan(result.collapsed);
		expect(result.collapsed - result.medium).toBeGreaterThanOrEqual(120);
		expect(result).toEqual({ collapsed: 491, full: 78, medium: 366 });
	});
});

describe("snapDetent", () => {
	it("느리게 놓으면 가장 가까운 단계로 가요", () => {
		expect(snapDetent({ detents, velocityY: 0, y: 300 })).toBe("medium");
		expect(snapDetent({ detents, velocityY: 499, y: 200 })).toBe("full");
	});

	it("빠르게 아래로 놓으면 아래의 다음 단계로 가요", () => {
		expect(snapDetent({ detents, velocityY: 500, y: 470 })).toBe("collapsed");
	});

	it("빠르게 위로 놓으면 위의 다음 단계로 가요", () => {
		expect(snapDetent({ detents, velocityY: -500, y: 600 })).toBe("medium");
	});

	it("더 갈 단계가 없으면 끝 단계에 머물러요", () => {
		expect(snapDetent({ detents, velocityY: 900, y: 700 })).toBe("collapsed");
		expect(snapDetent({ detents, velocityY: -900, y: 100 })).toBe("full");
	});
});

describe("nextDetent", () => {
	it("접힘 → 중간 → 펼침 → 접힘 순서로 돌아요", () => {
		expect(nextDetent("collapsed")).toBe("medium");
		expect(nextDetent("medium")).toBe("full");
		expect(nextDetent("full")).toBe("collapsed");
	});
});
