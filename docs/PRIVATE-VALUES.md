# 私人值清單

公開版 repo 把私人值改成佔位符。重建時逐項填寫下表的值，並遵守兩條規則：

- 填好的版本只留在自己的環境，不要把填好私人值的檔案推回公開 repo。
- 密碼與金鑰不屬於這份清單。這套系統不需要任何密鑰，排程與技能都不應該存放密鑰。

## 佔位符對照

| 佔位符 | 出現位置 | 填寫方式 |
| --- | --- | --- |
| `<GOAL_ID>` | `cron/daily-self-research.md` 報告步驟 | 建立追蹤目標之後取得的識別碼，排程用它記錄每晚的活動 |
| `<GOAL_SLUG>` | `cron/daily-self-research.md` 排程參數 | 追蹤目標的 slug，排程 owner 寫成 `goal:<GOAL_SLUG>` |
| `<READER_SPACE_SLUG>` | `cron/daily-self-research.md` 同步步驟 | 閱讀器 Space 建立之後的 slug，`space/space.json` 裡的 slug 是範例預設值，平台指派不同 slug 時以平台為準 |
| `<READER_LIBRARY_DIR>` | `cron/daily-self-research.md` 同步步驟 | 閱讀器 Space 目錄底下 `library/` 的絕對路徑 |
| `<REPORT_SPACE_SLUG>` | `cron/daily-self-research.md` 可選報告步驟 | 擁有者若有報告佇列 Space，填它的 slug；沒有就刪掉可選步驟，只用聊天報告 |
| `<REPORT_ACTION>` | `cron/daily-self-research.md` 可選報告步驟 | 報告 Space 接收報告的 action 名稱與參數形狀，由擁有者依自己的 Space 定義填寫 |

## RSS 來源清單

- 真實的 RSS 清單不進 repo。
- 技能目錄裡的 `assets/feeds.example.yaml` 是少量公開 feed 的範例，格式與真實清單相同。
- 重建時把範例複製成 `assets/feeds.yaml`，再換成擁有者自己的來源清單。
- 之後用 `scripts/rss.py feeds add` 與 `feeds remove` 維護清單。
- RSS 執行狀態存放在 `~/workspace/agent-notes/rss/`，屬於執行資料，不進 repo。

## 路徑慣例

技能與排程範本使用固定的工作區路徑：

- 筆記庫：`~/workspace/agent-notes/`
- 技能安裝位置：`~/workspace/custom-skills/self-research/`
- 文風規範技能安裝位置：`~/workspace/custom-skills/` 底下
- 主題地圖文件的副本目錄：預設是 `~/workspace/goals/goal/files/`。目標 slug 不同時，用環境變數 `SELF_RESEARCH_GOAL_FILES` 指定實際目錄。
- RSS 執行狀態目錄：可以用環境變數 `RSS_READER_DATA` 改寫。

## 閱讀器相依套件

- `space/package.json` 裡有幾條相依套件寫成 Muse 環境內的本機路徑，包含 `/opt/hatch/` 底下的 Space SDK 與工作區裡的套件 tarball。
- 這些路徑在別人的環境不存在，照抄無法安裝。
- 重建閱讀器時透過 Muse 的 Space 建置流程取得相依套件，平台會在建置時準備對應版本。
- `package.json` 在 repo 裡的角色是記錄相依清單與版本，路徑部分以建置環境為準。

這是目前的已知限制，文件不假裝這份 `package.json` 可以在 Muse 之外直接安裝。
