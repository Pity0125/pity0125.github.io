# 07 午後教室 × 玻璃 × Three.js 改版

> 更新：背景改為 Blender 烘焙的 3D 教室（`public/classroom/`，黃昏／月夜），由 `stage.js` 載入 `classroom-bg.js`（three.js r170）。
> 資訊卡改用 CSS 毛玻璃（backdrop-filter），不再用自訂折射 shader；舊的水彩背景圖（`public/assets/images/classroom*.jpg`）已不使用。

## 概念
安靜的午後教室背景（`public/assets/images/classroom.jpg`）鋪滿整個畫面，所有資訊卡都是「玻璃」，
折射、模糊背後的教室。右上角可切換三種光線：日光／黃昏／夜色。

## 結構
- `index.html`：版面與內容。需要玻璃效果的元素加 `data-glass`（作品卡 `.model-card` 自動套用）。
- `src/scripts/stage.js`：Three.js（r160，CDN import map）。背景 shader → 離屏貼圖 → 每個玻璃元素一個圓角矩形折射 mesh，位置每幀跟 DOM 同步。
- `src/scripts/theme.js`：三色調狀態、儲存、View Transition 暈開切換，並發出 `portfolio:tone-change`。
- `src/styles/site.css`：新版全部樣式；同時是 WebGL 失敗時的 CSS 毛玻璃備援。
- 沿用的互動：`gallery.js`、`models.js`、`categories.js`、`motion.js`（DOM 結構維持相容）。

## 備援
`<html>` 有 `gl` class 才使用 WebGL；沒有 WebGL、CDN 或圖片失敗時，自動使用 CSS 背景圖＋ backdrop-filter。

## 待你補
`index.html` 裡 `data-todo` 的「待補充」欄位（關於、聯絡）。
