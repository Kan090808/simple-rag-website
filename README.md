# Bedrock Claude Agent - AWS S3 RAG 系統

支持文字、圖片、System Prompt 和 RAG（檢索增強生成）的 AWS Bedrock Claude Agent 系統。

## 功能特性

- ✅ 支持文字和圖片輸入
- ✅ 自定義 System Prompt
- ✅ AWS S3 RAG 文件檢索
- ✅ 支持多個 S3 文件來源
- ✅ Web 介面
- ✅ 對話歷史管理

## 系統要求

- Node.js 18+（TypeScript 版本）
- AWS 憑證配置（AWS CLI 或環境變數）
- AWS Bedrock 和 S3 訪問權限

## 安裝依賴

```bash
npm install
```

## 運行方式（NestJS）

網頁應用提供友好的用戶界面，支持文字、圖片輸入和實時對話。

```bash
npm run dev
```

打包後啟動：

```bash
npm run build
npm start
```

訪問 `http://localhost:5001` 打開網頁介面。

**功能：**
- 文字對話
- 圖片上傳和分析
- 對話歷史
- RAG 文件自動檢索

## 配置說明

### 網頁應用（NestJS + TypeScript）

編輯 `src/constants.ts` 中的 S3 RAG 配置：

```ts
export const S3_RAG_SOURCES = [
  {
    bucket: "bedrock.biatalk.cc",
    keys: ["1113.txt", "1205.txt"]
  }
];
```

**支持的配置方式：**

1. **指定具體文件**（推薦）：
   ```ts
   {"bucket": "bucket-name", "keys": ["file1.txt", "file2.txt"]}
   ```

2. **按前綴列出**：
   ```ts
   {"bucket": "bucket-name", "prefix": "path/"}
   ```

3. **多個來源**：
   ```ts
   export const S3_RAG_SOURCES = [
       {"bucket": "bucket1", "keys": ["file1.txt"]},
       {"bucket": "bucket2", "prefix": "docs/"},
   ]
   ```

## 環境配置

### AWS 憑證

確保 AWS 憑證已正確配置：

**選項 1: AWS CLI 配置**
```bash
aws configure
```

**選項 2: 環境變數**
```bash
export AWS_ACCESS_KEY_ID=your_key
export AWS_SECRET_ACCESS_KEY=your_secret
export AWS_DEFAULT_REGION=ap-northeast-1
```

## 文件結構

```
agent-core/
├── src/
│   ├── main.ts            # NestJS 入口
│   ├── app.module.ts      # NestJS 模組
│   ├── app.controller.ts  # API 路由
│   ├── services/
│   │   └── graph.service.ts # LangGraph 編排服務
│   ├── graphs/            # LangGraph 流程
│   ├── rag.ts             # RAG 檢索
│   ├── translate.ts       # 翻譯
│   ├── detect.ts          # 語言/心情檢測
│   ├── cache.ts           # 內存快取
│   └── constants.ts       # 系統提示與 RAG 設定
├── package.json           # 依賴與腳本
├── tsconfig.json          # TS 編譯設定
├── README.md              # 本文件
└── templates/
    └── index.html         # 網頁前端
```

## 常見問題

### 1. AWS 認證錯誤

**解決：** 檢查 AWS 憑證配置
```bash
aws sts get-caller-identity
```

### 2. S3 訪問拒絕

**解決：** 確保 IAM 用戶有 S3 和 Bedrock 訪問權限

## 使用示例

### 網頁應用例子

1. 訪問 `http://localhost:5001`
2. 在文字框輸入問題
3. 點擊「發送」
4. 查看 AI 回應（會自動引用 S3 RAG 文件內容）

## 技術棧

- **後端框架**: NestJS (platform-express)
- **流程編排**: LangGraph (JS)
- **AI 模型**: Claude 3 Haiku (Bedrock)
- **文件存儲**: AWS S3
- **RAG**: AWS Knowledge Base / S3
- **語言**: TypeScript

## 許可證

MIT License

## 支持

如有問題，請檢查 AWS 配置和依賴安裝。
