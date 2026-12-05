# 清掉網站已不使用的檔案（先用 git rm，之後可用 git 還原）。在專案根目錄執行：  powershell -ExecutionPolicy Bypass -File .\cleanup-unused.ps1
$ErrorActionPreference = "Continue"
$items = @(
  "index.legacy.html",
  "src/scripts/daylight.js",
  "src/scripts/entry-loader.js",
  "src/scripts/night-sky.js",
  "src/styles/base.css",
  "src/styles/categories.css",
  "src/styles/daylight.css",
  "src/styles/gallery.css",
  "src/styles/models.css",
  "src/styles/motion.css",
  "src/styles/night-sky.css",
  "src/styles/scene.css",
  "src/styles/tokens.css",
  "public/classroom",
  "public/ryokan",
  "public/assets/images",
  "public/assets/fonts/yomogi",
  "public/assets/projects/stillfeather/settings-theme.png",
  "public/assets/projects/draco/blue-flame.webp",
  "public/assets/projects/draco/boss-door.webp",
  "public/assets/projects/draco/flow-attack.webp",
  "public/assets/projects/draco/flow-boss.webp",
  "public/assets/projects/draco/flow-dodge.webp",
  "public/assets/projects/draco/flow-hud.webp",
  "public/assets/projects/draco/kane-attack.webp",
  "public/assets/projects/draco/moonlit-arena.webp",
  "public/assets/projects/draco/options.webp",
  "public/downloads",
  "public/assets/icons",
  "public/assets/videos"
)
foreach ($i in $items) {
  git rm -r -f --ignore-unmatch -- $i 2>$null | Out-Null
  if (Test-Path $i) { Remove-Item -Recurse -Force $i }
  Write-Host "removed $i"
}
Get-ChildItem -Recurse -Force -Filter .gitkeep | Where-Object { $_.FullName -notmatch "\\\.git\\" } | ForEach-Object { git rm -f --ignore-unmatch -- $_.FullName 2>$null | Out-Null; Remove-Item -Force $_.FullName -ErrorAction SilentlyContinue }
Write-Host "done. 檢查 git status 後再 commit。"
