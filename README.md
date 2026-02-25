# RAG 問答機器人

純前端、無後端的 RAG（檢索增強生成）問答工具。  
透過 **OpenRouter API** 呼叫 `amazon/nova-lite-v1`，所有資料僅存於瀏覽器 `localStorage`，無需安裝任何依賴。

## 功能

- 🔑 OpenRouter API Key 設定（存於 localStorage）
- 📄 上傳本地知識文件（.txt / .md / .csv / .json / .html）
- 🔍 自動 TF-IDF + 關鍵字 Boost 檢索相關片段
- 💬 多輪對話、顯示引用來源
- 🗑 清除對話 session

## 系統要求

- 無需安裝任何套件
- 任何現代瀏覽器（Chrome / Edge / Firefox / Safari）
- 一組 [OpenRouter](https://openrouter.ai) API Key

## 使用方式

### 開啟工具

直接用瀏覽器開啟 `templates/index.html` 即可，無需伺服器：

```bash
open templates/index.html
```

或直接把檔案拖曳到瀏覽器視窗。

若需要透過 HTTP 提供服務（例如部署至靜態主機），只需把 `templates/index.html` 放到任何靜態伺服器即可。

### 設定 API Key

1. 至 [openrouter.ai/keys](https://openrouter.ai/keys) 取得 API Key
2. 貼入左側「API 設定」欄位
3. 點擊「儲存 Key」，Key 會存入瀏覽器 `localStorage`

### 上傳知識文件

1. 點擊左側「上傳知識文件」區塊，或直接拖曳文件進去
2. 支援格式：`.txt` `.md` `.csv` `.json` `.html`
3. 文件會分塊並存入 `localStorage`，重新整理後仍保留
4. 可隨時點× 移除個別文件

### 開始提問

在底部輸入框輸入問題，按 **Enter** 送出（**Shift+Enter** 換行）。  
機器人會自動從已載入文件中檢索相關內容並回答，回答下方顯示引用來源。

按右上角 **清除對話** 重置 session。

## 專案結構

```
templates/
└── index.html    # 完整的單頁應用（HTML + CSS + JS，零依賴）
```

## 技術棧

- **模型**: `amazon/nova-lite-v1`（透過 OpenRouter API）
- **檢索**: 客戶端 TF-IDF cosine similarity + 關鍵字 Boost
- **儲存**: 瀏覽器 `localStorage`（API Key、文件、對話歷史）
- **依賴**: 純原生 HTML / CSS / JavaScript，零 npm 套件

## 注意事項

- `localStorage` 容量約 5–10 MB，上傳大量文件時可能觸及上限
- 所有資料僅存於本地瀏覽器，不會上傳至任何伺服器（除 OpenRouter API 呼叫）
- API Key 以明文存於 `localStorage`，請勿在公用裝置使用

## 許可證

MIT License
