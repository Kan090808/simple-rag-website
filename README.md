# 🧠 智慧記憶助理 - Smart Memory Bot

打造個人 AI 助手，將學習能力存入瀏覽器。隨著對話累積，AI 漸漸認識你的偏好、習慣、需求、標準和知識。

**Pure Frontend • 無需伺服器 • 完全私密 • 零依賴**

---

## ✨ 核心功能

- **🧠 長期記憶系統**: AI 自動從對話中萃取 5 類記憶（偏好、習慣、要求、身份、知識），並在每次對話時注入系統提示，讓 AI 記住你
- **💬 智慧流式聊天**: 使用 OpenRouter API 串接 50+ 模型，支援流式輸出（字一個一個出現）
- **🎨 完整記憶管理**: 可手動新增、編輯、刪除或清除全部記憶；查看 AI 學到的所有資訊
- **🤖 模型自選**: 7 個推薦模型，可根據需求切換（快速回應、推理深度、成本考量）
- **💾 本地儲存**: 所有資料（API Key、對話、記憶）存於瀏覽器 localStorage，完全離線
- **📱 響應式設計**: 深色主題，320px 側邊欄 + 即時聊天區，行動版友善

---

## 🏗️ 架構設計

```
[User Input]
    ↓
[Format System Prompt]
    ├─ Base Prompt
    └─ Inject All Memories (preference/habit/requirement/identity/knowledge)
    ↓
[Stream to OpenRouter API]
    ↓
[Display Streaming Response]
    ↓
[Background: Extract New Memories]
    ├─ Send latest exchange to LLM (EXTRACT_PROMPT)
    ├─ Parse JSON array response
    └─ Add valid discoveries to collection
    ↓
[UI Update: Memories list + header count]
```

**存儲結構** (localStorage):
```json
{
  "smb_api_key": "sk-or-...",
  "smb_model": "google/gemini-2.0-flash-001",
  "smb_memories": [
    {
      "id": "mem-1707234856",
      "category": "preference",
      "content": "用戶偏好使用繁體中文回應",
      "createdAt": 1707234856000,
      "updatedAt": 1707234856000
    },
    ...
  ],
  "smb_history": [
    {"role": "user", "content": "..."},
    {"role": "assistant", "content": "..."},
    ...
  ]
}
```

### 記憶 5 爆好 (5 Memory Categories)

| 類別 | 用途 | 範例 |
|------|------|------|
| **preference** | 用戶偏好、風格、口味 | "喜歡簡潔回答"、"偏好使用繁體中文" |
| **habit** | 用戶日常習慣、規律 | "每天早上 6 點起床"、"週末避免工作" |
| **requirement** | 特定需求、限制、標準 | "需要符合 ISO 9001 標準"、"代碼注重可讀性" |
| **identity** | 個人身份、角色、背景 | "軟體工程師"、"小型創意團隊成員" |
| **knowledge** | 學到的技術、領域知識 | "用戶使用 React 和 TypeScript"、"專案用 PostgreSQL" |

### 推薦模型

**快速回應 & 日常聊天**:
- `google/gemini-2.0-flash-001` ⭐ **推薦** — 極快、記憶友善、免費額度多
- `anthropic/claude-3.5-haiku` ⭐ **推薦** — 對話品質最好、理解力強

**複雜推理 & 代碼生成**:
- `anthropic/claude-3.5-sonnet` 🏆 — 最高品質、推理深、處理複雜邏輯

**透明思維過程**（看模型思考步驟）:
- `deepseek/deepseek-r1` — 開源推理模型，展示完整思維鏈
- `google/gemini-2.0-flash-thinking` — Google 的思維模型

**成本優化**:
- `amazon/nova-lite-v1` — 最便宜 (~$0.07/M tokens)
- `openai/gpt-4o-mini` — 平衡品質 & 成本

---

## 🚀 5 分鐘快速開始

### 1️⃣ 取得 OpenRouter API Key

1. 訪問 [OpenRouter](https://openrouter.ai) → 註冊或登入
2. 進入 [Keys 頁面](https://openrouter.ai/keys) → 建立新 Key
3. 複製 API Key（形如 `sk-or-...`）

### 2️⃣ 打開應用

- **本地開發**: 在瀏覽器直接開啟 `templates/index.html` （雙擊或拖進瀏覽器）
- **部署到 GitHub Pages**: 見下方部署章節

### 3️⃣ 設定 API Key

1. 左側「API 設定」→ 貼入 Key
2. 點「💾 儲存 Key」→ Key 自動存到瀏覽器
3. 頭部顯示 ✓ 已連接

### 4️⃣ 選擇模型與開始聊天

1. 左側「模型選擇」→ 下拉選模型
2. 底部輸入框 → 輸入問題 → **Enter** 送出
3. AI 實時流式回應，邊回應邊學習你

### 5️⃣ 查看 & 管理記憶

- **自動記憶**: 回應完畢後，左側記憶列表自動更新，顯示 "🧠 學到 N 條新記憶"
- **手動新增**: 點左側「➕」按鈕 → 選分類 & 輸入內容 → 保存
- **編輯/刪除**: 懸停記憶卡 → 點 ✏️ 或 🗑️
- **清除全部**: 點「🗑️ 清除全部」

---

## 📦 部署到 GitHub Pages

### 前置條件
- GitHub 帳號
- 此專案已 push 到你的帳號（例: `Kan090808/simple-rag-website`）

### 步驟

1. **進入 Repo Settings**
   - GitHub → 你的 repo → Settings → Pages

2. **啟用 GitHub Pages**
   - Source: Deploy from a branch
   - Branch: `main` (或 `master`)
   - Folder: `/ (root)`
   - 點 Save

3. **稍候部署完成**
   - 通常 1-2 分鐘
   - 頁面會顯示 Live URL: `https://你的用戶名.github.io/simple-rag-website/`

4. **訪問應用**
   - 打開上述 URL
   - 開始使用！

**為什麼 GitHub Pages 適合**?
- ✅ 完全免費
- ✅ 無需伺服器或後端
- ✅ 自動 HTTPS
- ✅ 更新只需 git push
- ✅ 支援靜態資源 （HTML/CSS/JS）

---

## 🔒 隱私 & 安全

- **完全本地**: 所有資料僅存於你的瀏覽器，不上傳到我們的伺服器
- **API Key 保護**: 
  - 存於瀏覽器 localStorage（僅該域名可訪問）
  - 不傳送到任何伺服器端（除了 OpenRouter）
  - 強烈建議定期更新 Key 或使用專用 Key（非主帳號）
- **瀏覽歷史**: 所有對話記錄和記憶僅保存在你的裝置
- **清除方式**: 清空瀏覽器快取或點「🗑️ 清除全部」

---

## ⚙️ 常見問題 FAQ

### Q1: 能同步到多台裝置嗎？
**A**: 目前不行。localStorage 只限單台瀏覽器。未來可考慮 Supabase 同步，但需要伺服器。

### Q2: 記憶會永遠保留嗎？
**A**: 是的，直到你手動刪除或清空瀏覽器快取。localStorage 壽命與瀏覽器相同。

### Q3: API 使用量多少？
**A**: 
- **聊天**: 視所選模型而定（Gemini Flash ~$0/M，Sonnet ~$3/M tokens）
- **記憶萃取**: 每回應後自動呼叫一次（開銷很小，用快速模型）
- **估算**: 正常使用 1000 條對話約 $2-10（取決模型選擇）

### Q4: 可以用自己的 LLM 嗎?
**A**: 可以改程式碼！模型呼叫在 `callLLMStream()` 和 `callLLMOnce()` 函數。需改用你的 API 端點。

### Q5: 記憶萃取失敗了怎麼辦?
**A**: 檢查：
1. API Key 是否有效
2. OpenRouter 帳號額度是否充足
3. 瀏覽器主控台 (F12 → Console) 有無錯誤訊息
4. 網路連線是否正常

---

## 🛠️ 技術細節

| 項目 | 詳情 |
|------|------|
| **前端** | 純 HTML/CSS/JavaScript，0 框架依賴 |
| **API** | OpenRouter (統一介面，支援 50+ 模型) |
| **流式** | Fetch ReadableStream，字一個一個顯示 |
| **存儲** | 瀏覽器 localStorage (~5-10 MB) |
| **引出記憶** | LLM 自動從交換內容中提取 JSON |
| **UI** | 深色主題，Grid 佈局，響應式 |

**核心演算法**:
1. 使用者輸入 → 格式化為聊天訊息
2. 拉取所有記憶 → 字串注入系統提示
3. 呼叫 OpenRouter 流式 API → 即時渲染文字
4. 背景啟動萃取任務 → 用 LLM 分析新記憶
5. 解析 JSON 陣列 → 新增至 localStorage
6. 更新 UI → 頭部顯示記憶計數

---

## 📝 使用建議

- **API Key**: 用 OpenRouter 自己的帳號，便於成本追蹤
- **模型切換**: 簡單問題用 Gemini Flash（快＆便宜），複雜推理用 Sonnet
- **記憶清理**: 定期檢視記憶，刪除過時或不符合的項目
- **複製分享**: 記憶無法直接分享，但可手動複製記憶內容給朋友
- **備份**: 重要記憶可複製到筆記本或 GitHub Gist 備份

---

## 🎯 未來改進方向

- [ ] 多裝置同步（Supabase / Firebase）
- [ ] 記憶搜尋 & 標籤篩選
- [ ] 匯出記憶為 JSON / CSV
- [ ] 暗/亮主題切換
- [ ] 多語言支援
- [ ] 記憶版本控制（undo/redo）
- [ ] 與 Obsidian / Logseq 整合
- [ ] 語音輸入 & 文字轉語音

---

## 📄 License

MIT — 自由使用、修改、分享

---

**開發者**: Kan090808 | **最後更新**: 2025 年 2 月

有任何問題或建議？歡迎開 Issue 或 PR！
