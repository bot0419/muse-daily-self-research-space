# 重建手冊

照這份手冊的順序操作，可以在新的 Muse 環境重建整套每日自主研究系統。順序不能任意交換，技能與筆記庫要先就位，閱讀器與排程才有東西可讀。私人值的填寫方式查 `docs/PRIVATE-VALUES.md`。

## 前置條件

- Muse 帳號與可用的工作區。
- Python 3，用來執行技能腳本與字型子集腳本。
- fontTools 與 brotli 套件，字型子集腳本需要它們，brotli 用於 WOFF2 壓縮。
- 兩套文風規範技能，來源與安裝位置寫在 README 的相依技能一節。

## 步驟一，安裝技能

1. 把 `skill/self-research/` 整個目錄複製到 `~/workspace/custom-skills/self-research/`。
2. 把 `writing-style-guideline` 與 `chinese-content-writing-guideline` 兩套技能安裝到 `~/workspace/custom-skills/` 底下。兩套技能來自 GitHub 上的 copilot-prompt 專案，本 repo 不附它們的內容。
3. 確認兩個 linter 可以執行：
   - `~/workspace/custom-skills/writing-style-guideline/scripts/lint.sh`
   - `~/workspace/custom-skills/chinese-content-writing-guideline/scripts/lint.sh`

## 步驟二，建立筆記庫與 RSS 清單

1. 建立筆記庫目錄 `~/workspace/agent-notes/`。
2. 在筆記庫裡放一份 `_index.md` 索引，格式參考 `space/library/_index.md` 的範例，分類段落底下逐行列出筆記連結與一行速覽。
3. 把 `skill/self-research/assets/feeds.example.yaml` 複製成同目錄的 `feeds.yaml`，換成擁有者自己的 RSS 來源清單。
4. 執行 `python3 ~/workspace/custom-skills/self-research/scripts/rss.py feeds list`，確認清單讀得到。
5. 執行 `python3 ~/workspace/custom-skills/self-research/scripts/topic_map.py build`，產生主題地圖三份文件。

## 步驟三，建立閱讀器 Space

- 用 `space/` 的原始碼建立 TypeScript Space，目錄結構照 repo 裡的形狀放進 Space 目錄。
- `space/library/` 裡的範例筆記先保留，閱讀器用範例資料驗證通過之後，再換成真實筆記的副本。
- 相依套件透過 Muse 的 Space 建置流程取得。`space/package.json` 裡的本機路徑相依在別的環境不存在，處理方式查 `docs/PRIVATE-VALUES.md` 的閱讀器相依套件一節。

## 步驟四，產生字型子集

字型產生檔不進 repo，建置閱讀器之前要先產生。

1. 從 Google Fonts 官方 repo 下載三套 OFL 字型的原始檔，放到一個暫存目錄：
   - `Iansui-Regular.ttf`：<https://github.com/google/fonts/raw/main/ofl/iansui/Iansui-Regular.ttf>
   - `NotoSansTC[wght].ttf`：<https://github.com/google/fonts/raw/main/ofl/notosanstc/NotoSansTC%5Bwght%5D.ttf>
   - `CascadiaCode[wght].ttf`：<https://github.com/google/fonts/raw/main/ofl/cascadiacode/CascadiaCode%5Bwght%5D.ttf>

   檔名保留網址編碼（例如 `NotoSansTC%5Bwght%5D.ttf`）或寫成方括號，腳本都能讀取。授權檔已經在 repo 的 `space/client/src/assets/fonts/` 裡，不需要另外下載。
2. 執行 `python3 space/tools/subset-fonts.py <字型來源目錄>`。
3. 確認腳本產生了兩個輸出：
   - `space/client/src/fontData.ts`
   - `space/client/src/assets/fonts/` 底下的 woff2 分塊

腳本讀取 `space/library/` 裡的 Markdown 檔案決定字元集。缺少 `fontData.ts` 時閱讀器原始碼無法建置，因為 `client/src/fonts.ts` 直接引用它。筆記庫長出子集外的字之後，重新執行腳本並重新建置閱讀器。

## 步驟五，建立追蹤目標與每日排程

1. 建立一個追蹤目標承載每日研究，記下目標的識別碼與 slug。
2. 照 `cron/daily-self-research.md` 建立排程，參數如下：
   - 排程 id：`daily-self-research`
   - 執行時間：每天凌晨 1 點
   - 時區：`@user.current`，跟隨使用者目前的時區
   - owner：`goal:<GOAL_SLUG>`
   - timeout：3600 秒
3. 把範本內文裡的佔位符換成實際值。
4. 報告步驟依擁有者的環境二選一：
   - 保留聊天報告。
   - 接上自己的報告 Space。

## 驗證清單

重建完成之後逐項驗證，每一項都要看到實際結果才算通過。

- 執行 RSS 工具的 fetch 指令，候選清單檔案有產生，內容以不可信外部內容的標記包覆。
- 執行主題地圖工具的 check 指令，輸出有列出候選與最接近的既有筆記。
- 打開閱讀器 Space，範例筆記出現在對應分類，標題、日期與標籤和範例檔案一致，外部圖片顯示佔位框。
- 把一篇新筆記放進筆記庫並執行複製步驟，重新打開閱讀器，新筆記出現在清單裡。
- 手動觸發一次排程或等它在凌晨執行，確認筆記寫入、索引更新、主題地圖重建、副本同步與報告送達五件事都發生。
- 閱讀器的字型在目標裝置上正確呈現，內文是 Noto Sans TC，標題是 Iansui。

## 常見失敗

- 閱讀器打開之後沒有內容：通常是 `library/` 副本沒有複製成功，或副本目錄路徑填錯。先檢查副本目錄裡有沒有 Markdown 檔案，再檢查排程同步步驟的路徑。
- 閱讀器建置失敗並指出找不到 `fontData.ts`：字型子集還沒產生，回到步驟四。
- 字型呈現成系統字體：子集沒有涵蓋頁面字元，或內嵌沒有生效。重新執行子集腳本並重新建置。
- 主題地圖工具警告地圖過期：筆記數與地圖不一致。執行 build 重建之後再選題。
- RSS 抓取失敗：失敗的 feed 會列在候選清單尾端。來源失效時用 feeds remove 移除，並記錄理由。
