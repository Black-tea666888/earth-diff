# Earth Diff：台灣地表變化偵測

選一個地方、兩個時間點，用 Sentinel-2 衛星影像找出這塊土地改變了什麼：新開發、植被增減、崩塌、水體變化。

純靜態網頁，沒有後端，所有運算都在瀏覽器裡完成。

## 怎麼運作

1. **找影像**：向 Microsoft Planetary Computer 的 STAC 目錄查詢範圍內的 Sentinel-2 L2A 影像（10 m 解析度，約每 5 天一張）。
2. **挑無雲影像**：先下載每張候選影像的 64×64 雲層分類（SCL）縮圖，算出「這個範圍內」的雲量，再挑最多 8 張雲最少、平均分散在各季的影像。
3. **只下載需要的範圍**：用 Planetary Computer 的伺服器端裁切 API，一次取得裁好、已對齊經緯度網格的 6 個波段（`.npy` 格式，前端自己解析）。
4. **最綠像素合成**：每個像素保留 NDVI 最高的那次觀測，讓作物收割、休耕這類季節變化不會被當成開發。
5. **變化分類**：比較兩張合成影像的 NDVI（植生）、NDWI（水體）、NDBI（建物）。陰影像素和孤立像素會被濾掉。

| 類別 | 條件（簡化） |
|---|---|
| 新開發／裸露地 | 原本有植被 → 之後全年不綠，且 NDBI 上升 |
| 植被減少 | 原本有植被 → 之後全年不綠 |
| 植被增加 | NDVI 上升超過 0.25，且之後 > 0.4 |
| 新增水體／水體消失 | NDWI 由負轉正 > 0.2，或反過來 |

## 本機執行

ES modules 不能從 `file://` 載入，需要一個本機伺服器：

```sh
cd ~/Desktop/earth-diff
python3 -m http.server 8765
# 打開 http://localhost:8765
```

## 測試核心演算法（Node）

```sh
npm install
node test/run.mjs 25.075 121.24 5 2018-01-01 2018-12-31 2025-01-01 2025-12-31 out/taoyuan
# 產生 out/taoyuan_a.png、_b.png、_chg.png
```

## 預設地點的預先計算結果

首頁的 4 個預設地點會直接讀 `cache/<id>/` 裡預先算好的結果（前後影像、變化分類、逐年動畫），打開就有畫面；按「開始比對」才會即時重算。

- GitHub Actions「Precompute presets」會在 `core.js`、`presets.js` 或 `tools/precompute.mjs` 改動時自動重算並 commit，也可以在 Actions 頁面手動執行。
- 本機重算：`npm install && node tools/precompute.mjs`（可加地點 id，例如 `shuinan`）。

## 全台鄉鎮市區

- 「全台鄉鎮市區」選單可以選任何一個縣市和鄉鎮市區（共 368 區，`data/towns-index.json`）。
- 每區以中心點 5 × 5 公里比較 2018 和 2025 年，結果預先算好放在 `cache/towns/<代碼>/`（JPEG，約 50 MB）。
- 首頁地圖依 `data/town-stats.json` 把每個鄉鎮上色（`data/towns-lite.geojson` 是簡化過的界線，約 100 KB）。電腦版滑鼠移到鄉鎮上會顯示數據，點一下打開；右邊可選縣市，看縣市摘要和各鄉鎮排序。無雲影像太少（少於 4 張或不到 3 季）的區不列入排名。
- 「分享這份報告」分享的是 `r/<代碼>.html`：每個鄉鎮一個小頁面，帶有自己的標題、2018→2025 數字和衛星圖，LINE、Facebook 等預覽才會顯示這個鄉鎮，打開後馬上轉到 `town.html?c=<代碼>`。由 `node tools/town-pages.mjs` 產生，重算鄉鎮的 workflow 會自動更新；Site checks 會檢查它們是否和資料一致。
- 重算：GitHub Actions →「Precompute townships」→ Run workflow（每個縣市一個工作，約 10 分鐘）。演算法改了要勾 force。

## 高解析時光機與縮放

- Sentinel-2 是每像素 10 公尺。地圖上的「高解析時光機」改用 Esri World Imagery Wayback（2014 年起的歷史高解析影像，約 0.5–1 公尺），左右兩個日期用中間的線拖曳比較（`wayback.js`）。日期是影像收錄日，實際拍攝可能更早。
- 前後對比可以滾輪、兩指縮放和拖曳；放大 3 倍以上顯示真實像素。「銳利化」只影響顯示，不影響分析。

## 導覽與更多資料

- 地圖左上角的標題數字會跟著縣市和「顯示」的變化類型更新（數字會滾動到新值）。「播放變化最多的 6 個地方」會自動飛到每一站並展示前後對比；「隨機看一區」從變化較大的區隨機挑一個。
- 打開鄉鎮後有四個分頁：數據、地方簡介（維基百科 REST API，CC BY-SA）、雨量氣溫（Open-Meteo 歷史天氣 ERA5，CC BY 4.0）、資料來源。維基和氣候只在點分頁時才載入。

## 開場地球

- `globe.js` 用 three.js（`vendor/`，MIT）畫出可拖曳的地球，Sentinel-2 雙星在近極地軌道上繞行並經過台灣，地面畫出 290 公里寬的拍攝帶；經過台灣時鄉鎮界線會亮起。高度放大 2.2 倍、速度加快，畫面上有註明。
- 地球影像是 NASA Blue Marble／Black Marble（`media/earth-*.jpg`）。沒有 WebGL 時改顯示前後對比圖。按「進入地圖」會先飛到台灣再打開地圖。

## 收藏與登入

- 「☆ 收藏這個地點」和「最近比對」不登入也能用，資料存在瀏覽器（localStorage）。
- 用 Google 登入後，清單會透過 Firestore 同步到每台裝置。沿用廢墟回收隊的 Firebase 專案（`ruins-recovery-team`），資料放在 `users/{uid}/save/earth-diff`，現有的安全規則已經限定只有本人能讀寫，所以不用改規則。
- Firebase SDK 只在按登入、或以前登入過的人再次造訪時才下載，第一次打開的訪客不用多下載。
- 加到主畫面（iPhone 獨立視窗）時，Firebase 的彈窗會被擋，改用 Google 官方登入按鈕。

## 發布新版

GitHub Pages 會把檔案快取 10 分鐘。改了 JS 或 CSS 後，把 `index.html` 裡所有 `?v=` 的版本字串改成新的（例如日期加字母），回訪的人才不會拿到新舊混在一起的程式。

每個 pull request（和改到程式的 push）都會跑「Site checks」（`node tools/check.mjs`，幾秒鐘）：所有 JS 能解析、`data/` 和 `cache/*/meta.json` 是合法 JSON、頁面裡的本機連結和 `sw.js` 預先快取的檔案都存在，而且改過的 JS／CSS 在每個載入它的頁面都換了新的 `?v=`。本機也可以跑：`node tools/check.mjs origin/main`。

## 檔案

- `core.js`：搜尋、下載、合成、變化偵測、上色（無相依套件，瀏覽器與 Node 共用）
- `app.js`：地圖、表單、前後對比滑桿、分享連結
- `account.js`：收藏、比對紀錄、Google 登入與同步
- `presets.js`：預設地點（網頁和預先計算共用）
- `tools/precompute.mjs`：產生 `cache/` 的預先計算結果
- `districts.js`：行政區統計（把每個像素歸到鄉鎮市區，再統計各類變化面積）
- `gif.js`：逐年動畫的 GIF 編碼（無相依套件）
- `i18n.js`：中英文切換（靜態文字用 `data-en`，動態文字用 `t(zh, en)`）
- `data/towns.geojson`：鄉鎮市區界線，已簡化（見資料來源）
- `edview.js`：排行頁與香港頁共用的互動地圖和前後對比滑桿；外框 `data/shapes-*.json` 由 `node tools/shapes.mjs` 產生
- `explain.html`：原理說明頁
- `index.html`、`style.css`：介面
- `vendor/leaflet/`：Leaflet 1.9.4（BSD 2-Clause，放在本站，不靠外部 CDN；離線時地圖程式也能從快取載入）

## 資料來源

完整的授權標示、免責聲明與隱私說明在 `legal.html`（網站頁尾「版權、授權與隱私」）。


- Sentinel-2 影像 © Copernicus／ESA，經 Microsoft Planetary Computer 提供
- 底圖 © Esri World Imagery
- 地名搜尋 © OpenStreetMap Nominatim
- 鄉鎮市區界線 © 內政部國土測繪中心，取自 [titaneric/Taiwan-GeoJSON](https://github.com/titaneric/Taiwan-GeoJSON)（已用 mapshaper 簡化，20% 頂點保留）。該 repo 未標示授權條款，使用前請再確認原始資料的授權。

自動判讀結果，不是官方資料。
