# Champions Calc：產品規格

2026-12-05 與用戶逐項確認。之後的改動要先跟用戶確認，再更新這份文件。

## 範圍
- 自己用的網站，英文介面，只做電腦版，不做帳號。
- 只支援 Pokémon Champions 的**當前 regulation**，舊 regulation 不保留。
- Singles（官方排位，即 Showdown 的 BSS）和 Doubles（VGC）都做。網站頂部有全站 **VGC | BSS** 切換（內部值是 Doubles / Singles）。之所以不叫 Singles / Doubles，是為了跟 calc 場地的 Singles/Doubles 區分：場地那個只影響傷害公式，可以臨時切換，例如對手只剩一隻時算範圍招式。頂部切換同時決定：
  - dropdown 顯示哪個格式的 usage set
  - calc 預設的場地
  - team strip 只列出哪個格式的隊伍

## 架構
- 基於 smogon/damage-calc（MIT）。repo 只放我們自己的檔案，每次建置時抓上游最新 master，再套上我們的改動（見 README）。
- 上游原有的檔案一律不改：靠建置後的轉換（`tools/transform.mjs`）和自己的 CSS/JS（`web/`）。
- Hosting：GitHub Pages，`asayayaya/champions-calc`（public）。
- 隊伍存在瀏覽器（localStorage）。提供「Backup all teams」下載備份檔和還原，超過 30 天沒備份會提醒。

## 每日自動更新
- 每天自動跑：偵測 regulation、抓上游最新代碼、建置、跑引擎測試、合理性檢查，全部通過才上線。失敗時舊版本照常運作，並寄 email 通知。
- 網站頂部顯示 regulation 和更新日期。
- 偵測到新 regulation，但上游 calc 引擎在那之後沒有更新過：網站顯示黃色提示，同時寄 email。上游超過 7 天還沒跟上，而用戶急著用，才由 Claude 手動補機制。

## 數據
- **Doubles 真實 set：** 來自 Limitless 比賽的公開隊伍表。
  - 只算當前 regulation、參賽至少 32 人、最近 30 天的比賽，所有參賽者的隊伍都算。
  - 道具、特性、4 個招式相同就算同一個 set，nature 取這組最常見的。每隻寶可夢取前 3 個。
  - SP 的估算順序：
    1. 遊戲內排位數據裡最常見、而且適合這個 set 的分配：nature 適合它（同上的規則），set 只有物理招式時物攻要投得不比特攻少，只有特殊招式時相反。
    2. 當前 regulation 的 Smogon 天梯裡，同一寶可夢配同一 nature 最常見的分配。
    3. 上一個 regulation 的 Smogon 天梯。
    標示 "SP estimate"。
  - 新 regulation 至少有 100 支隊伍才切換。
  - **實作細節：**
    - Limitless 很多當前 regulation 的比賽標成 "CUSTOM" 或沒有標示；新 regulation 剛開始時 Limitless 還沒有它的標籤，主辦會選上一個（Reg M-D 的比賽標成 "M-C"）。所以：
      - 名稱寫明當前 regulation 的，一律算當前（名稱優先於標籤）。
      - 標成上一個 regulation、但在換規則之後舉辦、名稱又沒寫上一個 regulation 的，當作不明。
      - 其他按標籤，再按名稱判斷。
      - 不明的：至少 10% 的隊伍用了本 regulation 才開放的寶可夢或道具，才算當前 regulation。
    - 每個 set 至少要 2 支隊伍用過才列出。
    - 比賽名稱寫明是 Scarlet/Violet（SV、Regulation I 這類單字母 regulation）的不算。
    - 每天最多向 Limitless 抓 80 場比賽的隊伍表；已快取的不算在內，30 天內的合格比賽全部計入。
    - 隊伍表裡寶可夢的名字是遊戲的寫法（"Alolan Ninetales"、"Eternal Flower Floette"、"Indeedee ♀"），所以先用它的 id（Showdown 寫法，"ninetales-alola"）對應。Mega Stone 的拼法和 Showdown 不同時（"Staraptorite"），按寶可夢名稱找對應的石頭。（2026-12-15 之前只用名字，這些寶可夢的比賽 set 一直被漏掉。）
    - 已結束比賽的隊伍表會快取在 GitHub Actions，每天只抓新的比賽。
    - Limitless 抓不到的話，那天就只顯示合成 set，不會讓整個更新失敗。
    - calc 裡的標示是 `Incineroar (Tournament #1 · 32 teams · SP estimate)`，team builder 裡可以展開看是哪些比賽。
- **合成 set（兩種格式都有）：** 每個欄位取最常見的組合。
  - **來源：**
    - Pikalytics 每日數據。
    - Smogon 月度統計（1630 段，樣本不夠時用 1500）。
    - 遊戲內排位數據：Pokémon Champions Battle Data（championsbattledata.com），每天鏡像遊戲自己的 Ranked Battle Data。
  - **遊戲內排位數據（2026-12-09 加入）：**
    - VGC（Doubles）和 BSS（Singles）都有，新 regulation 第一天就有數據，一天更新幾次。
    - 每隻寶可夢有招式、道具、特性、nature、SP 分配（各自的 %）和排名位置；沒有使用率 %。
    - 每天抓 3 個小檔案：`data/meta/index.json` 和當天的 Doubles、Singles。抓不到時改用它在 GitHub 的鏡像（Gheist23/pokemonbattledata）。
    - **用哪一季：** 遊戲內的賽季（M9 = Reg M-D）約 4 週換一次，和 regulation 不同步。
      - 只用在當前 regulation 開始前 6 天之內或之後才開始的賽季（state/regulation.json 的開始日期是我們第一次看到新 Showdown 格式的日子，可能比遊戲內晚一兩天）。新賽季還沒出現時（換規則當天的早上），那天不用，並在 log 裡警告。
      - 新賽季第一天的檔案如果很薄（少於 150 隻，或少到通不過檢查），而上一季也在當前 regulation 內、而且不超過 7 天，就改用上一季最後一天。
      - 每個檔案在官網和 GitHub 鏡像各自檢查（賽季、格式、至少 50 隻），官網的不合格就改抓鏡像。
      - 數據超過 7 天沒更新，就當作沒有。
    - **nature 和 SP：** 它的 nature 和 SP 是兩份分開的清單。適合一個 SP 分配的 nature：提升的那一項有投資（超過 4 點；2 點這種零頭不算），降低的那一項沒有投資（4 點以內）；中性 nature 都適合。每個分配配上適合的 nature 裡最常見的；都不適合時用中性 nature。速度分組也只算適合的 nature。
    - **Mega：** 和 Pikalytics 一樣拆開（持有該 Mega Stone 至少 20%），但數據是按種類的，所以各形態共用同一份清單。同一種類拆出的形態偏向的攻擊方明顯不同時（物攻減特攻的差距相差至少 40），物理型的 Mega 形態只取物攻投得較多的 SP 分配和物理、變化招式，特殊型的 Mega 形態相反；招式依序取 Pikalytics、Smogon、遊戲內數據裡第一個有至少 4 個該方招式的來源。沒有該方的 SP 分配時不用遊戲內的分配，改用 Smogon 的；留下的分配按比例放大，讓速度分組的比例和其他寶可夢可比。例如 Charizard-Mega-X 取物理配置，Mega-Y 取特殊配置。原形態不篩選；本身明顯是物理型的形態不會被分成特殊型，反之亦然。
    - **誰有合成 set：** 排名前 120 名，加上 Pikalytics 和 Smogon 使用率至少 1% 的。排名在 120 名之後、但上一個 regulation 有 set 的，也用這個 regulation 的遊戲內數據，不用舊的 set。
    - **快取：** 只在 GitHub Actions 快取裡保留最近一天處理過的清單（不是原始檔），網站和 GitHub 鏡像都掛掉時最多沿用 3 天（數據本身也不能超過 7 天），並標示 "not updated today"。離線執行（--offline）不論多舊都用這份快取。
    - **部署檢查：** 每日部署前比較 usage set 數量（最多減少 50%）。這次有遊戲內數據時比總數；沒有時只比有使用率 % 的 set，而且線上版本至少有 20 個才比。換 regulation 那天不比較。
    - **使用條款：** 要求署名 "Battle data provided by Pokémon Champions Battle Data" 加連結，顯示在每頁的頂部和 team builder 的來源說明；不可轉存成鏡像或檔案庫。
  - **每個欄位的優先順序：**
    - 招式、道具、特性：Pikalytics → 當前 Smogon → 遊戲內數據。前面的來源缺某一欄時，那一欄用下一個來源的。
    - nature + SP：遊戲內數據（每天更新，而且就是遊戲本身的天梯）→ 當前 Smogon → 上一個 regulation 的 Smogon。
  - **使用率：** 有 Pikalytics 或 Smogon 的使用率就顯示 %；只有遊戲內數據的，顯示遊戲內排名，例如 "#5 in-game"。
  - **排序：** 有使用率的按使用率；只有排名的接在後面，按排名（同一種類拆出的形態排名相同，用得多的形態在前，例如只有 25% 帶石頭時原形態排在 Mega 前面）；只有上一個 regulation 數據的排最後。
  - 沒有任何招式數據的寶可夢不生成合成 set。
  - 一隻寶可夢在新 regulation 有數據（Pikalytics 或 Smogon 使用率至少 1%，或在遊戲內數據的前 120 名；120 名之後但上一個 regulation 有 set 的也算），才切換成新 regulation 的 set。
- **Singles 只有合成 set**，因為沒有比賽隊伍表可用。BSS 現在主要靠遊戲內排位數據（Pikalytics 沒有 BSS，Smogon 要等月底）。
- **實作時查到的限制（2026-12-05）：**
  - Pikalytics 只有招式、道具、特性，沒有 SP 和 nature（2026-12-09 起 SP 和 nature 改以遊戲內排位數據為主）。
  - Pikalytics 只有 VGC 的使用率前 50 名，而且沒有 BSS Reg M-D，所以 BSS 在 2026-12-09 之前完全靠 Smogon，現在主要靠遊戲內排位數據。
  - Smogon 每月 1 號左右才發布上個月的數據。新 regulation 的 nature 和 SP 現在從第一天起就來自遊戲內排位數據；只有遊戲內數據也沒有的寶可夢，才沿用上一個 regulation 的 Smogon 分配（標示 "SPs from Reg X ladder"），或標 "no SP data"。
  - Pikalytics 把 Mega 用戶併入原形態，所以拆開：持有某個 Mega Stone 至少 20% 的，各自成為一個 Mega set；不帶 Mega Stone 的也至少 20%，才保留原形態的 set。
- **換 regulation 的空窗期：** 沿用上一個 regulation 在新規則下仍合法的 set，標示 "from Reg X"。
- **合法清單：** 每天從 Showdown 的 Champions 數據生成。Mega 對應從 Mega Stone 的數據取（一顆石頭可對應多個形態，例如 Floette-Eternal → Floette-Mega、三種 Tatsugiri 各自的 Mega）。
- **換 regulation 時** 記下真正的上一個 regulation 和它的 Showdown 格式（新系列如 N-A 無法從名字推算上一個）。
- 合成 set 在 Pikalytics 缺某一欄（招式、道具或特性）時，那一欄依序改用當前 Smogon、遊戲內數據的。Smogon 的 1% 使用率門檻只決定誰有合成 set，比賽 set 補 SP 時仍可查低於 1% 的寶可夢。
- SP 來自上一個 regulation 天梯的，calc dropdown 也標 "SPs from Reg X"。
- 上游的 Smogon 分析 set、舊 regulation 的 set、上游自己的 usage set 全部隱藏，改用我們自己生成的數據。
- **查過但不用的來源（2026-12-09）：**
  - **Showdown replay：**
    - BSS 的 replay 很少，而且沒有隊伍表。
    - VGC 的 open team sheet 只有約 12% 的 Bo1 對戰有，而且 SP 欄位一律是空的。
    - 可以考慮以後用來補 VGC 的完整 set 和 BSS 的使用率 %。
  - **Smogon / pkmn：** 沒有比每月更快的數據。
  - **Pikalytics：** 沒有 BSS（只有 Reg M-A），也沒有 JSON API。
  - **官方：** 沒有公開的 Champions 對戰數據網站或 API。
  - **Pikalytics 的 "Top on ladder"、op.gg、GameWith、yakkun、ChampDex：** 和 championsbattledata.com 是同一個上游。
  - **pokemon-zone、Altema、LabMaus、Trainer Tower、RK9：** 擋爬蟲或沒有可用數據。
  - **VGCPastes 試算表：** 有完整 SP，但只是自選的展示隊伍，數量少，每個 regulation 的分頁 ID 都要手動找。

## Calc
- **搜尋 dropdown：**
  - 排序是：我的隊伍 set（`Species (Team: 名稱 · slot N)`）、比賽真實 set、合成 set、Blank Set。
  - 只顯示當前格式的 set。
- **SP preset：**
  - 選項有 HP/Def、HP/SpD、Atk/Spe、SpA/Spe、HP/Atk、HP/SpA、Reset。
  - 按下去會覆蓋整個 SP 分配：兩項各 32 點，剩下 2 點固定放（HP/Def 放 SpD，HP/SpD 放 Def，Atk/Spe 和 SpA/Spe 放 HP，HP/Atk 放 Def，HP/SpA 放 SpD）。
  - 不改 nature。
  - 另外加上 66 點總上限檢查：Total 顯示「x / 66」和剩餘點數，超過時變紅；單項超過 32 的輸入框也標紅。只警告，不阻止輸入。（上游 calc 本身會把手動輸入的單項 SP 限制在 32，所以單項標紅只會出現在載入的 set 上。）
- **左邊 strip：** 我的隊伍 6 格，點一下載入左邊。Switch team 的 dropdown 只列出當前格式的隊伍。
- **右邊 strip：** 對手隊伍。可以貼 pokepaste 網址或文字、選已存的隊伍，或者逐隻從 usage set 選。點一下載入右邊。貼上的隊伍會記住到下次打開，另外有 "Save as team" 按鈕。
- **Mega：** 帶 Mega Stone 的寶可夢直接載入 Mega 形態，格子上有開關可以切回原形態。usage set 也一樣。
- **修改：** 在 calc 裡的修改只是暫時的，按 "Save to team" 才會寫回隊伍，改過的格子標 "modified"。
- 網站記住上次選的格式和隊伍。寶可夢圖示用 Showdown 的 sprites。
- **實作細節（第 4 階段）：**
  - 螢幕寬度至少 1640px 時，strip 是面板兩側的直排；較窄時，自動變成面板頂部的一行。
  - 對手 strip 的來源可以是「貼上或挑選的隊伍」（存在瀏覽器，下次打開還在），也可以是任何一支已存的同格式隊伍。對手 strip 上的修改不會寫回任何隊伍。
  - Save to team 保留隊伍原本的招式順序（calc 面板可能用不同順序顯示），新招式放進被替換掉的位置。
  - 在另一個分頁用 team builder 修改隊伍，calc 分頁會即時更新；反過來也一樣（team builder 收到別的分頁的修改後，用最新的資料繼續編輯，不會用舊資料覆蓋）。如果載入到 calc 的那一格在別的分頁被改了，Save to team 會拒絕寫回。
  - 從搜尋 dropdown 選自己隊伍的 set，和從 strip 點一樣算「已載入」，改了也能 Save to team。
  - 隊名在 dropdown 裡只保留一般字元（去掉括號、< > & 引號），同名隊伍自動加 #2、#3。
  - Mega 以 Mega 特性載入；只改了別的欄位就 Save to team 時，保留隊伍原本的（原形態）特性。
  - 對手 strip 選了已存的隊伍後切換格式，若該隊不是新格式的就改回顯示貼上的隊伍。
  - calc 不認識的外觀形態（Vivillon-Icy Snow、Alcremie-Ruby-Cream 等）以原種載入。

## Team builder（Showdown 式版面）
- **版面：** 左邊是隊伍列表，中間 6 格，右邊是 usage set 列表（每個寶可夢最多 3 個真實 set 加 1 個合成 set）。按 Apply 會覆蓋整格，可以 Undo。
  - 如果該 set 沒有 SP 數據，Apply 時保留原本的 SP 和 nature。
  - 空格時，右邊顯示當前格式的使用率排行，點一下就加入並套用合成 set。
  - 隊伍列表顯示所有格式的隊伍，用 VGC 或 BSS 標籤區分。頂部切換只決定新建隊伍和匯入隊伍的預設格式。
- **匯入：** pokepaste 網址（用 `/json` 端點；標題變隊名，notes 變備註）或 Showdown 格式文字。
- **匯出：**
  - "Copy as text"
  - "Export to Pokepaste"：用表單 POST 到 pokepast.es，開新分頁，得到的網址任何人都能看
- **格式：** SP 寫在 `EVs:` 那一行，跟 Showdown 和 pokepaste 一致。
- **合法性：**
  - 下拉選單只列出合法選項，不合法的標紅。
  - Species Clause、Item Clause 或 SP 超過 66 時顯示警告，但不阻止儲存。
- **換 regulation 後：** 不合法的隊伍保留並標紅，不會自動刪除。
- **每支隊伍：** 有格式標籤，有 Team ID 欄位（遊戲內 Replica Team 代碼，只是文字，可以一鍵複製），可以改名、複製、刪除。

## 開發順序
1. **基礎：** repo、網站上線、每日自動更新。
2. **Calc 小功能：** SP preset、66 點上限、dropdown 過濾。
3. **Team builder：** 加上合成 set 的數據管道。
4. **串連：** dropdown 加入自己隊伍的 set、左右兩條 strip、Save to team。

Doubles 真實 set 的數據管道排在第 3 或第 4 階段之後。

## v2（2026-12-05 開始）
- **Speed Tiers 頁（`speed.html`）：** 自己隊伍的速度排在當前格式 usage 前 20/30/50 名（或全部）中間。
  - 對手的速度來自 usage 數據的全部 spread（遊戲內排位數據優先，否則 Smogon；數據生成時先按 nature 的速度修正 + 速度 SP 合併）：每隻按「產生的速度值」分組，列出最常見的一組，加上佔 10% 以上的其他組（最多 3 行）。遊戲內數據的 nature 和 SP 是分開的清單，所以每個 SP 分配按「適合它的 nature」的比例分到各個速度修正組（例如同一個 32 速分配，Jolly 和 Adamant 用戶各佔一部分）。
  - 10% 以上帶 Choice Scarf 的寶可夢多一行 Scarf 速度。沒有 SP 數據的列出最快（+Spe 32）和無投資兩行。
  - 可選 Trick Room（反向排序）、天氣或場地（只對特性是 Chlorophyll、Swift Swim 等的寶可夢加倍）、雙方各自的速度等級、Tailwind、麻痺；可選「每隻都加一行最快速度」。
  - 頂部摘要：自己每隻寶可夢比多少隻快、同速、慢（對每隻對手最常見的速度）。點摘要裡的寶可夢會捲到表格裡那一行；往下捲後右下角有「↑ Top」。和自己同速的行標黃。
  - 對手順序和數據一致：當前 regulation 按 usage 排，只有上個 regulation 數據的排在後面，並標 "Reg X"（Matchups 同樣）。
- **Matchups 頁（`matchups.html`）：** 威脅矩陣，行是 usage 前 10/20/30/40 名，列是自己的 6 隻。
  - 每格用 calc 自己的傷害引擎雙向計算，各取平均傷害（所有傷害亂數的平均）最高的招式，顯示傷害百分比和 KO 機率。KO 機率只用傷害亂數計算（不計 Leftovers、天氣扣血等），所以可能和 calc 本身的 KO 文字不同；「需要的攻擊次數」是 KO 機率達 50% 的最少次數。
  - 對手用 Usage Composite set；Mega Stone 和 calc 一樣不傳給引擎；Choice Scarf 計入速度。
  - 場地：VGC 是 Doubles（範圍招式 75%），BSS 是 Singles；特性帶來的天氣和場地（Drought、Grassy Surge 等）會套用，兩邊都有時以較慢那隻為準。Intimidate、Protect、殘血和回復不計。
  - 顏色：需要的攻擊次數較少的一方佔優，次數相同時看誰先動：先比招式的先制度，再比速度（含 Choice Scarf，以及該格天氣/場地下 Swift Swim 等特性的加倍；Trick Room 反過來）。綠色是自己先 KO，紅色是對手先 KO。
  - 每行最後一格是「有幾隻能應付」，0 隻標 Threat；底部是每隻自己寶可夢的優勢場數。
  - 點任何一格會打開 calc，Pokémon 1 是自己那隻（用矩陣計算時的隊伍和形態，Mega 會以 Mega 形態載入），Pokémon 2 是對手的 Usage Composite set。
- **自訂 SP preset：** calc 和 team builder 的 preset 列最後都有 "+ Save"，把當前 SP 存成有名字的 preset（不含 nature），兩邊共用，按 × 刪除。超過 32 或 66 點不能存。
- **部分套用：** team builder 的 usage set 上方有 "Apply:" 勾選（Item / Ability / Moves / Nature + SPs，會記住）。只在格子已經是同一隻寶可夢時生效；新加入的寶可夢一定套用整個 set。沒勾 Ability 時特性一律不動（套用道具後變得不合法的話，提示訊息會說明，編輯區照常顯示警告）；勾了 Ability 但 usage set 的特性和結果的道具不合法時，保留原本的特性。
- Speed Tiers 和 Matchups 使用和 calc 相同的「目前隊伍」（每個格式各記一支）。
- **Teams 頁（隊伍庫，2026-12-15）：** 每日從網上收集的完整 VGC 隊伍，可以搜尋、篩選，一鍵加入 team builder 或成為 calc 的對手。
  - **只有 VGC：** 沒有公開來源提供完整的 BSS 隊伍；切到 BSS 時頁面會說明。
  - **來源：**
    - **Limitless 比賽：** 和比賽 set 同一批比賽（當前 regulation，數據薄時也收上一個，標示），每位選手的隊伍都收，附名次、戰績、國家和隊伍表連結。隊伍表沒有 SP，用和比賽 set 相同的方法估算並標 "SP estimate"；估算不出的標 "No SPs for some"（SP 是 0）。寶可夢先用 id 對應，不合法但帶 Mega Stone 時按石頭找（Limitless 把帶 Floettite 的 Floette-Eternal 寫成 "floette"）。
    - **VGCPastes Repository：** 社群整理的 Google 試算表，收錄頂尖選手和 content creator 的隊伍，有完整 SP、遊戲內 Team ID（rental code）、比賽和名次、來源和影片連結。
      - 每天從試算表的 htmlview 頁按名稱（"Champions M-D"）找出當前和上一個 regulation 的分頁，下載 CSV；欄位按標題名稱找，不靠位置。
      - 每列的 PokePaste 用 `/json` 端點下載，永久快取在 `data-cache/pastes/`（paste 不會改）；每次最多下載 300 個新的、每個間隔 0.8 秒、最多花 8 分鐘，其餘留到之後幾天（當前 regulation 的分頁先抓）。
      - 用和 team builder 匯入相同的規則解析（EVs 行是 SP，舊 EV 數字會換算）；有不合法寶可夢、道具或招式的隊伍不收。帶自己 Mega Stone 時可以寫 Mega 的特性（Mawile 的 Huge Power）。
      - SP 不合規則（超過 32 或總共超過 66）或沒寫的，和比賽隊伍一樣估算。只估算缺的那幾隻，其餘保留 paste 的 SP；每隻都記下 SP 是不是估算的。
  - **整隊規則（兩個來源都一樣，和 team builder 相同）：** Species Clause、Item Clause、Mega Stone 只能給自己的寶可夢、招式學得會而且不重複、特性合法、nature 合法、SP 在 32 / 66 內；不合的整隊不收，部署前也檢查一次。
    - Showdown 天梯隊伍暫時不收。
  - **去重：** 同一選手（名字或 handle）、同樣 6 隻寶可夢、日期相差 7 天內，算同一支隊伍：保留 VGCPastes 那份（真實 SP），補上 Limitless 的比賽人數、連結、名次和戰績。一位選手可能用同一隊打幾場比賽，所以：paste 寫了比賽名稱時，只和名稱相同的那場合併（一方名稱的每個詞都在另一方裡，例如 "Sitrus Series #86" 和 "🍋Sitrus-Series🍋|Champions-MD|#86"）；沒寫的話選日期最近的。
  - **檔案：** `ext/data/teams.json`（每隻寶可夢壓成一列：種類、道具、特性、nature、6 項 SP、4 個招式；SP 是估算的再加一個 `1`，檔案標 `setEstimates: true`。沒有這個標記的舊檔案只知道整隊有沒有估算：比賽隊伍的 SP 全是估算，paste 隊伍只說「有些是估算」）。Limitless 的比賽排名快取改為存整列（選手、名次、戰績、隊伍），舊格式的快取會重抓一次。任一來源失敗不會讓更新失敗；都失敗時保留前一天的檔案，但換了 regulation 就不保留（舊隊伍可能已不合法）。部署前檢查每支隊伍都合法。
  - **搜尋和篩選：**
    - 文字搜尋（選手、Limitless 帳號、VGCPastes handle、標題、比賽、寶可夢、道具、Team ID；每個字都要符合）。
    - 包含 / 排除寶可夢（可多選，自動完成）。
    - 來源（比賽 / 選手和 creator）、名次（冠軍、前 4、8、16、32）、日期（7 / 14 / 30 天）、比賽人數、有 Team ID、只要真實 SP、regulation（當前 / 上一個 / 兩者）。
    - 排序：最佳名次（名次，再按比賽人數）、最新、最大比賽。每次顯示 30 支，"Show more" 再多顯示。篩選會記住（`ext.teams.filters.v1`）。
  - **每支隊伍：** 6 隻圖示（帶 Mega 石的顯示 Mega）、標題或選手、比賽、名次、戰績、日期、來源；Team ID 可複製；Limitless 隊伍表、PokePaste、來源、影片連結；"Show sets" 展開 6 張小卡：每隻的圖示（帶 Mega 石的顯示 Mega）、道具、特性、nature（綠色 + 升、紅色 − 降）、有投的 SP、4 個按屬性上色的招式（長名字換行顯示全名；滑鼠移上去看屬性和分類）；估算的 SP 在那張卡標 "estimate"，上方一行說明（比賽隊伍：隊伍表沒有 SP；paste 隊伍：標了的不是 paste 的），來源和估算都沒有的寫 "None in the source"。加入 team builder 時，notes 列出哪幾隻的 SP 是估算的、哪幾隻沒有。純文字用 "Copy as text"。
  - **動作：**
    - "Add to Team Builder"：新增一支 VGC 隊伍，名稱是隊伍標題，Team ID 填入 rental code，備註記下比賽、選手和連結。先存檔再改記憶體，空間滿了不會改壞。
    - "Use as opponent"：成為 calc 的對手隊伍（同 Paste，清掉舊對手的 Mega 開關），格式切到 VGC（在 calc 的 Find team 裡也一樣）並打開 calc。
    - "Copy as text"：Showdown 格式。
  - **其他入口：** calc 右邊 Opponent 的 "Find team"（對話框裡直接套用），team builder 左欄和空白頁的 "Browse teams"，以及匯入對話框的 "From the team library…"。
  - 頁面註明來源：Limitless 和 VGCPastes Repository。
- **Patch notes 頁（`patch-notes.html`，2026-12-16）：** 每個 regulation 新增和改了什麼，最新的在上面，從開服的 M-A 開始。
  - **怎麼算出來：** 每個 regulation 存一份「快照」：當時合法的寶可夢（屬性、種族值、特性、招式表）、Mega、道具（含說明）、招式（屬性、分類、威力、命中、PP、先制度、範圍、追加效果機率、會心等級、連擊、吸血、反作用、回復、說明）、特性（說明）。只收有合法寶可夢能用的招式和特性（Showdown 列出它知道的全部）。每個 regulation 和前一個的快照比較，就是它的 patch notes。
    - **PP：** 用遊戲裡顯示的數字：Champions 每招都有滿 PP Up，(基本 PP / 5 + 1) × 4（10 → 12，5 → 8），和官方 patch notes 一致。
    - **說明：** Showdown 現在把說明放在 text data（有 Champions 自己的寫法時用那個），舊版放在招式本身；兩種都讀。只比較短說明，比較時忽略 Showdown 改過的寫法（1.5x / 1.5×、X*50 / X × 50、空白、Sunny Day / Sun、Rain Dance / Rain），一邊沒有說明時不算改動。長說明不比（Showdown 常改寫）。同一個函式也修好了 dex.json 的說明（之前 Showdown 改了存放位置，team builder 的招式、特性、道具說明一直是空的）。
    - **招式表：** 按招式分組（「Psych Up：Alakazam、Starmie…」），和 Serebii 的寫法一樣。新招式自己列出誰學得會，不再出現在各寶可夢的改動裡；從遊戲移除的招式只列一次（附原本誰會）。只比兩個 regulation 都有的寶可夢。
  - **過去的 regulation：** `state/regulations/<REG>.json`，取自 Showdown 在那個 regulation 最後一天的版本（下一個 regulation 的數據加進去之前）：M-A 是 9e03ca096（6/17），M-B 是 81c39fb3f（9/8），M-C 是 75b873fd9（12/1）。用 `tools/regulation-snapshot.mjs <REG> <commit> <開始> <結束>` 生成：在 `showdown-history/`（不下載檔案內容的 clone，git-ignored）checkout 那個 commit、build，再用同一套 legality 程式算出來。
  - **之後的 regulation（自動）：** 每日更新把當天的快照存在 `data-cache/regulation-snapshot.json`（workflow 快取）。換 regulation 那天，前一天的快照就是剛結束那個 regulation 的最後狀態，存成 `state/regulations/<舊REG>.json`，workflow 在 data 步驟後 commit。快取不見時改用 Showdown 還保留的舊格式算，標 "approximate"（Showdown 可能已經用新數據跑舊格式，平衡改動可能漏掉）；這份的開始日期用再前一個 regulation 的結束日期（排序用開始日期，沒有的話用結束日期）。目前的 regulation 每天和前一個比較，Showdown 補完數據後 notes 也會跟著更新。
    - **缺了一個 regulation：** 每份快照記下前一個 regulation 是哪個（`previous`）。前一個沒保留下來（快取不見，Showdown 也沒有舊格式了）時，不和更舊的那個比較（否則兩個 regulation 的改動會混在一起），頁面寫明沒有改動清單、請看上面的官方連結；部署前檢查會 WARN。
  - **日期、版本、連結：** `state/regulations/info.json`，手動從 Serebii 查證：M-A 2026-04-08 – 06-17（開服），M-B 06-17 – 09-09（1.1.0），M-C 09-09 – 12-02（1.2.0），M-D 12-02 – 2027-03-03（1.3.0）；每個連到 Serebii 的 regulation 頁和 patch notes 頁。新的 regulation 沒有這些資料時，開始日期用 `state/regulation.json` 的 since，結束日期用下一個的開始。
  - **和官方對照（Serebii 的 patch notes）：** M-D 的招式表新增（Psych Up、Slack Off、Roost、Tailwind、Wonder Room、Play Rough）、5 個命中提升、Rock Slide 畏縮機率 30% → 20% 都對得上；M-C 的 Politoed 失去 Pound、Archaludon 失去 Mirror Coat 和 Metal Burst、Wish 和 Strength Sap PP 12 → 8 也對得上。Showdown 自己修的數據也會顯示成改動（頁面上有說明）。
  - **頁面：** 頂部搜尋（寶可夢、招式、特性、道具，每個字都要符合；只顯示符合的項目、段落和 regulation，收起的清單會打開，清空後再收起）和跳到各 regulation 的按鈕。每個 regulation：日期、版本、寶可夢 / Mega / 道具數量、Serebii 連結、一行摘要，然後只顯示有內容的段落：新寶可夢、新 Mega（附 Mega Stone）、新道具、新招式（屬性顏色、分類、威力、命中、PP、說明、誰學得會）、新特性、招式改動（例如「Accuracy 90% → 100%」，說明改了就列出 Before / Now）、特性改動、道具改動、寶可夢和 Mega 的改動（屬性、種族值、特性、合法格式）、招式表新增和移除、不再可用的東西。只在 VGC 或 BSS 其中一邊合法的標 "VGC only" / "BSS only"。第一個 regulation（M-A）列出開服時的全部寶可夢、Mega 和道具（預設收起）。不再合法的寶可夢用快照裡的 Showdown 圖片 id 顯示圖片。
  - **檔案：** `ext/data/patch-notes.json`（約 60 KB，workflow 也快取它）。失敗不會讓更新失敗：保留前一天同一 regulation 的檔案，換了 regulation 就不保留（頁面說今天沒有，明天再來）。部署前檢查最新的是當前 regulation，而且除了第一個之外每個都有比較結果（或標明缺了前一個）。
- **對話框（2026-12-09）：** 網站上所有對話框（calc 的 Paste、+ Usage、Screenshot，team builder 的 Import team、Import screenshots）點外面變暗的背景或按 Esc 都會關閉。按下和放開都在對話框外面才算，所以在對話框裡拖選文字、在外面放開不會關閉。共用 `web/tb/dom.js` 的 `showDialog()`。
- **快取版本：** 頁面載入我們的腳本時帶內容雜湊（?abcd1234）。build 時 ES module 之間的 import 也加上雜湊，而且雜湊包含它依賴的檔案，所以任何一個檔案改了，所有用到它的 module 網址都會變，瀏覽器不會把新舊版本混在一起（`tools/transform.mjs` 的 versionModuleImports）。
- **截圖匯入（team builder 的 "Import screenshots"，或匯入對話框裡的 "From in-game screenshots…"）：** 上傳遊戲內隊伍畫面的截圖（「わざ・もちもの / Moves & More」頁，加上可選的「Stats」頁），自動讀出隊伍。可以選檔、拖放或 Ctrl+V 貼上；同一頁再放一張會取代舊的。
  - 全部在瀏覽器裡完成，圖片不上傳。文字辨識用 Tesseract.js 7.0.0（從 jsDelivr 載入，固定版本加 SRI），引擎和語言數據第一次使用時下載（每種語言 1–3 MB），之後由瀏覽器快取。
  - 支援遊戲的 9 種語言（英、日、韓、簡中、繁中、法、德、西、意），在對話框裡選，會記住（`ext.tb.shotLang`），預設跟瀏覽器語言。
  - **找位置：** 用紫色找出 6 個面板和頂部的橫條，用黃綠色分頁標籤在左還是右判斷是哪一頁（和語言無關）。各欄位按面板內的相對位置裁切，所以不同解析度和不同裁切的截圖、影片截圖都能用；手機斜拍的照片通常不行。
  - **讀字：** 每個欄位用兩種黑白處理各讀一次，名字用遊戲語言的模型，數字和 Team ID 用英文模型。
  - **對名字：** 讀到的字不直接用，而是和官方名稱（PokéAPI 的多語言名稱表，每日更新時生成 `ext/data/names/<lang>.json`，PokéAPI 掛掉時沿用前一天的）做模糊比對：寶可夢對當前格式合法的種類；特性和招式只對那隻寶可夢的；道具對格式合法的。日文把片假名當平假名、忽略濁音和小字，韓文拆成字母比對。
  - **型態：** 遊戲只顯示種類名（Rotom-Wash 顯示成 Rotom），所以用名字＋特性＋招式＋能力值一起選最符合的型態；純外觀型態（Vivillon 等）選基本型態，有自己 Mega 的型態（Tatsugiri）分不出來時標黃讓使用者選。
  - **性格：** 不讀箭頭，用能力值反推：每種性格算出每項的 SP（降低的能力可能有兩個 SP 得出同一數值，都會試），和讀到的 SP 一致的最多者勝出。在確認畫面改性格時，SP 會按新性格重算。沒有 Stats 截圖時性格是 Hardy、SP 全 0。
  - **確認畫面：** 讀完顯示 6 隻的結果，沒把握的欄位標黃並變成下拉選單（最接近的選項在前，其他全部在後）。格子裡有字但讀不出來的欄位留空並標黃；格子本來就空（沒有道具）的才算確定。兩個選項都完全對上時（例如 Garchompite 和 Garchompite Z）也標黃。換掉某格的寶可夢只重新比對那一格，其他格已改的不受影響；選 "(not read)" 會把那格排除。
  - **Team ID：** 讀到就填入（必須是冒號後剛好 10 個字母或數字）；換截圖時會換成新讀到的，但使用者自己打的不會被覆蓋。
  - 按 "Add team" 新增隊伍，從 "Replace from import" 進來的話是 "Replace Pokémon"。儲存失敗（例如瀏覽器空間滿了）時隊伍不會被改動。
  - 大部分名字對不上時提示「遊戲語言對嗎？」；兩頁分別讀出的名字在同一格明顯不同時，提示可能是不同隊伍。
  - 換語言、換截圖或關閉對話框時，進行中的辨識會停止。PokéAPI 的名稱數據覆蓋率不足 90% 時視為壞數據，沿用前一天的。
- **對手截圖（calc 右邊 Opponent 的 "Screenshot"）：** 上傳對戰前的隊伍預覽截圖（深紅色面板，每格有寶可夢圖、屬性圖示、性別，沒有名字），讀出對手的 6 隻，每隻套用當前格式最常用的 Usage Composite set（沒有 usage 數據的只有種類和第一個特性），變成 Opponent 的貼上隊伍。
  - 全部在瀏覽器裡完成，圖片不上傳。可以選檔、拖放或 Ctrl+V 貼上。
  - **找位置：** 用深紅色找出面板（一列一隊），面板寬度按固定比例（高度的 2.6 倍）算，不受背景的紅色干擾；截圖裡有兩隊時預設用右邊那列，可以按 "Other team in the screenshot" 換（兩邊已改的選擇都會保留）。
  - **屬性：** 圖示的顏色（和語言無關），對照從遊戲截圖量出的 18 種屬性顏色（Poison 是估計值）。
  - **性別：** 藍色 ♂ / 紅色 ♀ 圖示，排除無性別的寶可夢和另一性別的型態（Indeedee-F 等）。dex.json 的每隻寶可夢多了 `gender`（'M'/'F'/'N'/'MF'）。
  - **圖片：** 和 Pokémon HOME 的 3D 圖比對（同樣的模型，但姿勢不一定相同）：顏色分佈為主（色相相鄰的格子互相分一點，容忍光線差異），加上 16×16 格子上的形狀（也比對左右翻轉）和長寬比；先去掉背景的細長光線。每日更新時下載每隻合法寶可夢的 HOME 圖（PokéAPI 的 sprites repo，Showdown 和 PokéAPI 預設型態不同的另外對應，例如 Maushold），算出描述值存成 `ext/data/sprites.json`；已算過的會快取（壞掉的快取會重新下載），新圖下載最多 5 分鐘，沒拿到 90% 就沿用前一天的。
  - **排序：** 屬性完全符合 +1，圖片相似度 0–1，性別不符 −0.5，usage 排名加一點點。確定的條件：屬性符合、性別不衝突、比第二名高 0.08 以上，而且沒有其他同屬性的寶可夢缺參考圖；其他標黃讓使用者選（下拉選單先列屬性符合的，再列全部）。
  - 套用時用打開對話框時的格式（VGC/BSS）；儲存失敗（瀏覽器空間滿了）時原本的對手隊伍不變。

## 已知事實（2026-12-05 查證）
- 當前是 Reg M-D，2026-12-02 到 2027-03-03。每 10–13 週換一次，週三 02:00 UTC 切換。
- SP 規則：總共 66 點，每項最多 32 點，IV 固定 31，等級 50。只有 Mega，沒有 Tera。
- 上游 calc 把 Champions 當成 generation 0，SP 透過 `evs` 欄位傳入。
- Showdown 格式 ID：`gen9championsvgc2026regmd`、`gen9championsbssregmd`。
