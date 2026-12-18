/**
 * lens-calc 단위 테스트 (Node + jsdom)
 *
 * 실행 예:
 *   NODE_PATH=/workspace/tools/jsd/node_modules node tests/lens-calc.test.js
 *
 * 단일 HTML 안의 인라인 스크립트를 jsdom에서 실행하고,
 * 페이지 맨 끝의 render() 직전에 테스트용 훅을 끼워 계산 함수와 DOM 출력을 함께 검증한다.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");

let JSDOM;
try {
  JSDOM = require("jsdom").JSDOM;
} catch (e) {
  console.error("jsdom을 찾을 수 없습니다. NODE_PATH로 jsdom이 설치된 node_modules를 지정하세요.");
  process.exit(2);
}

const htmlPath = path.join(__dirname, "..", "index.html");
let html = fs.readFileSync(htmlPath, "utf8");
const anchor = "  render();\n})();";
assert(html.includes(anchor), "테스트 계측 지점(render(); / IIFE 끝)을 찾지 못했습니다");
html = html.replace(
  anchor,
  "  window.__lensCalcTest__ = { compute: compute, pickDesign: pickDesign, sevOf: sevOf, " +
    "strongMeridian: strongMeridian, maxPower: maxPower, shareText: shareText, " +
    "setState: function (patch) { Object.keys(patch).forEach(function (k) { state[k] = patch[k]; }); render(); } };\n" +
    anchor
);

const dom = new JSDOM(html, {
  url: "https://bok08150-sudo.github.io/lens-calc/",
  runScripts: "dangerously",
  pretendToBeVisual: true
});
const { window } = dom;
const doc = window.document;
const api = window.__lensCalcTest__;
assert(api, "테스트 훅이 생성되지 않았습니다");

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS " + name);
  } catch (err) {
    failures.push({ name: name, err: err });
    console.log("FAIL " + name + " — " + err.message);
  }
}

const BASE = { sph: -6, cyl: -1.25, frame: "normal", lens: 50, pd: 63, bridge: 18, index: "auto" };
function set(o) {
  api.setState(Object.assign({}, BASE, o));
}
function text(sel) {
  return doc.querySelector(sel).textContent.trim();
}

/* ---------- 1. 순수 함수: 최강 경선·최대 굴절력 ---------- */
test("strongMeridian: -6.00/-1.25 → -7.25", function () {
  assert.strictEqual(api.strongMeridian(-6, -1.25), -7.25);
});
test("strongMeridian: +2.00/-2.00 → +2.00 (0.00이 아님)", function () {
  assert.strictEqual(api.strongMeridian(2, -2), 2);
  assert.strictEqual(api.maxPower(2, -2), 2);
});
test("strongMeridian: +4.00/-1.25 → +4.00", function () {
  assert.strictEqual(api.strongMeridian(4, -1.25), 4);
  assert.strictEqual(api.maxPower(4, -1.25), 4);
});
test("strongMeridian: +1.00/-3.00 → -2.00 (더 강한 경선이 마이너스)", function () {
  assert.strictEqual(api.strongMeridian(1, -3), -2);
  assert.strictEqual(api.maxPower(1, -3), 2);
});
test("strongMeridian: 0.00/-2.00 → -2.00, -2.00/-2.00 → -4.00, +2.00/0.00 → +2.00", function () {
  assert.strictEqual(api.strongMeridian(0, -2), -2);
  assert.strictEqual(api.strongMeridian(-2, -2), -4);
  assert.strictEqual(api.strongMeridian(2, 0), 2);
});

/* ---------- 2. 설계 단계 판정: 최대 굴절력 사용 ---------- */
test("pickDesign: +6.00/-1.00(경선 +6.00/+5.00)은 최대 6.00D 기준 양면비구면", function () {
  assert.strictEqual(api.pickDesign(6, -1, "normal", "medium"), "das");
});
test("sevOf: +6.00/-1.00은 최대 6.00D 기준 단계 2", function () {
  assert.strictEqual(api.sevOf(6, -1), 2);
  assert.strictEqual(api.sevOf(4, -1), 1);
});

/* ---------- 3. DOM 회귀: 기본 근시 케이스(변화 없어야 함) ---------- */
test("기본값 -6.00/-1.25: 최대 -7.25D · 테두리 5.1mm · 추천 1.67", function () {
  set({});
  assert.strictEqual(text("#powVal"), "-7.25D");
  assert.strictEqual(text("#thickVal"), "5.1mm");
  assert.strictEqual(text("#thickKey"), "테두리 두께 (최대)");
  assert.strictEqual(text("#idxVal"), "1.67");
  assert.strictEqual(text("#seVal"), "-6.63D");
  assert.strictEqual(text("#designVal"), "양면비구면 (DAS)");
});

/* ---------- 4. DOM 회귀: 신고된 버그(SPH +2.00 · CYL -2.00) ---------- */
test("SPH +2.00/CYL -2.00: 최대 굴절력 +2.00D, 중심 두께 2.6mm, 추천 1.56", function () {
  set({ sph: 2, cyl: -2 });
  assert.strictEqual(text("#powVal"), "+2.00D");
  assert.strictEqual(text("#seVal"), "+1.00D");
  assert.strictEqual(text("#thickKey"), "중심 두께");
  assert.strictEqual(text("#thickVal"), "2.6mm");
  assert.strictEqual(text("#idxVal"), "1.56");
  assert.strictEqual(text("#designVal"), "양면비구면 (DAS)");
  const why0 = doc.querySelector("#whyList li").textContent;
  assert(why0.includes("최대 굴절력 +2.00D"), "설명문에 +2.00D가 표시되어야 함: " + why0);
  assert(!why0.includes("0.00D —"), "0.00D로 표시되면 안 됨");
  assert(api.shareText().includes("중심 2.6mm"), "공유 문구가 중심 2.6mm여야 함: " + api.shareText());
  assert(api.shareText().includes("추천 1.56"), "공유 문구 추천이 1.56이어야 함");
});

test("SPH +2.00/CYL -2.00 결과는 SPH +2.00/CYL 0.00(같은 두 경선)과 같은 최대 굴절력·두께·추천", function () {
  set({ sph: 2, cyl: -2 });
  const a = { pow: text("#powVal"), thick: text("#thickVal"), idx: text("#idxVal"), key: text("#thickKey") };
  set({ sph: 2, cyl: 0 });
  const b = { pow: text("#powVal"), thick: text("#thickVal"), idx: text("#idxVal"), key: text("#thickKey") };
  assert.deepStrictEqual(a, b);
  assert.strictEqual(a.pow, "+2.00D");
  assert.strictEqual(a.thick, "2.6mm");
});

test("SPH +4.00/CYL -1.25: 최대 +4.00D · 중심 두께 3.7mm · 추천 1.60", function () {
  set({ sph: 4, cyl: -1.25 });
  assert.strictEqual(text("#powVal"), "+4.00D");
  assert.strictEqual(text("#thickVal"), "3.7mm");
  assert.strictEqual(text("#idxVal"), "1.60");
  assert.strictEqual(text("#thickKey"), "중심 두께");
});

test("SPH +2.50/CYL -2.00: 최대 +2.50D · 부하 2.5 경계로 추천 1.60", function () {
  set({ sph: 2.5, cyl: -2 });
  assert.strictEqual(text("#powVal"), "+2.50D");
  assert.strictEqual(text("#thickVal"), "2.8mm");
  assert.strictEqual(text("#idxVal"), "1.60");
});

test("SPH +6.00/CYL -1.00: 최대 +6.00D · 추천 1.67 · 설계 양면비구면", function () {
  set({ sph: 6, cyl: -1 });
  assert.strictEqual(text("#powVal"), "+6.00D");
  assert.strictEqual(text("#idxVal"), "1.67");
  assert.strictEqual(text("#designVal"), "양면비구면 (DAS)");
});

/* ---------- 5. DOM 회귀: 근시·혼합난시·평면 ---------- */
test("근시 -2.00/-2.00: 최대 -4.00D · 테두리 3.5mm · 추천 1.60", function () {
  set({ sph: -2, cyl: -2 });
  assert.strictEqual(text("#powVal"), "-4.00D");
  assert.strictEqual(text("#thickVal"), "3.5mm");
  assert.strictEqual(text("#thickKey"), "테두리 두께 (최대)");
  assert.strictEqual(text("#idxVal"), "1.60");
});

test("0.00/-2.00: 최대 -2.00D · 테두리 2.4mm", function () {
  set({ sph: 0, cyl: -2 });
  assert.strictEqual(text("#powVal"), "-2.00D");
  assert.strictEqual(text("#thickVal"), "2.4mm");
  assert.strictEqual(text("#thickKey"), "테두리 두께 (최대)");
});

test("혼합 난시 +1.00/-3.00: 더 강한 경선 -2.00D → 테두리 두께 모드", function () {
  set({ sph: 1, cyl: -3 });
  assert.strictEqual(text("#powVal"), "-2.00D");
  assert.strictEqual(text("#thickKey"), "테두리 두께 (최대)");
  assert.strictEqual(text("#gaugeLabel").startsWith("테두리 두께"), true);
  assert.strictEqual(text("#thickVal"), "2.4mm");
});

test("도수 0.00/0.00: 0.00D · 1.5mm 평면 · 구면", function () {
  set({ sph: 0, cyl: 0 });
  assert.strictEqual(text("#powVal"), "0.00D");
  assert.strictEqual(text("#thickVal"), "1.5mm");
  assert.strictEqual(text("#designVal"), "구면 (SPH)");
});

console.log("\n" + passed + " passed, " + failures.length + " failed");
dom.window.close();
if (failures.length) process.exit(1);
