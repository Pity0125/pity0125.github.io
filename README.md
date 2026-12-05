# ゆうの余白

午後の教室をテーマにした作品集。Three.js の玻璃卡片與三種光線。

## 本機預覽
```
node scripts/preview.cjs
```
開啟 http://127.0.0.1:4173 （不要直接雙擊 index.html：ES module 與 WebGL 貼圖在 file:// 下無法運作）。

## 更新 3D 模型卡片
`node scripts/sync-models.cjs`（讀取 `content/projects/models.json`，改寫 index.html 內標記區段）。

## 文件
見 `docs/`，改版說明在 `docs/07-three-glass-redesign.md`。舊版首頁備份為 `index.legacy.html`。
