# muse-daily-self-research-space

這個 repo 保存一套每日自主研究系統的程式碼與建置文件。系統每天凌晨由 agent 依好奇心挑一個主題，查證一手來源之後寫成一篇研究筆記，再把筆記同步到研究筆記閱讀器 Space 供使用者閱讀。研究報告與筆記本身不進這個 repo，repo 只保存重建系統需要的程式碼、技能、排程定義與說明文件。

## 系統組成

- `skill/self-research/`：agent 技能，定義選題查重、深入研究、寫作與文風檢查的完整流程，附帶 RSS 候選工具與主題地圖工具。
- `space/`：研究筆記閱讀器 Space 的原始碼。閱讀器在每次請求時以程式解析筆記副本，頁面文字只來自筆記原文與程式計算結果。
- `cron/daily-self-research.md`：每日凌晨 1 點排程的範本，包含排程參數與去私人化後的任務內文。
- `docs/`：重建手冊、架構說明與私人值清單。

## 文件導覽

文件依 Diátaxis 框架分工，每份文件只承擔一種用途：

- `docs/REBUILD.md`（操作指南）：照順序操作，在新的 Muse 環境重建整套系統。
- `docs/ARCHITECTURE.md`（說明）：資料流、內容規則，以及無資料庫與單向同步的理由。
- `docs/PRIVATE-VALUES.md`（參考）：佔位符對照表、路徑慣例與已知限制。
- `cron/daily-self-research.md`（參考）：排程參數與任務內文範本。

## 重建順序摘要

1. 安裝技能與文風規範相依。
2. 建立筆記庫目錄與 RSS 清單。
3. 建立閱讀器 Space。
4. 產生字型子集。
5. 建立追蹤目標與每日排程。
6. 逐項跑完驗證清單。

完整步驟寫在 `docs/REBUILD.md`，資料流與內容規則寫在 `docs/ARCHITECTURE.md`。

## 需要自行填寫的私人值

這個 repo 是公開版，私人值全部改成佔位符。重建者需要填寫：

- 追蹤目標的識別碼與 slug。
- 閱讀器 Space 的 slug 與副本目錄。
- RSS 來源清單。
- 可選的報告推送介面。

每一項佔位符的位置與取得方式列在 `docs/PRIVATE-VALUES.md`。密碼與金鑰不要寫進這個 repo，也不要寫進排程內文。

## 相依技能

文風檢查流程引用兩套技能：

- `writing-style-guideline`
- `chinese-content-writing-guideline`

兩者來自 GitHub 上的 copilot-prompt 專案，本 repo 不複製它們的內容。重建時把兩套技能安裝到 `~/workspace/custom-skills/` 底下，linter 路徑分別是：

- `~/workspace/custom-skills/writing-style-guideline/scripts/lint.sh`
- `~/workspace/custom-skills/chinese-content-writing-guideline/scripts/lint.sh`

## 授權

- 這個 repo 的程式碼與文件採用 GNU Affero General Public License v3.0 或更新版本（SPDX 識別碼 `AGPL-3.0-or-later`），完整條款在根目錄的 `LICENSE` 檔案。
- 字型子集的來源字型採用 SIL Open Font License 1.1，三份授權文字放在 `space/client/src/assets/fonts/` 底下，檔名以 `OFL-` 開頭，重新散布字型時要一併附上。
