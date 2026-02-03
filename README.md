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

## 項目架構

本項目採用**功能模組化架構**，按業務功能組織代碼，提高代碼可維護性和擴展性。

### 架構圖

```
src/
├── app.module.ts                 # NestJS 主模組
├── clearGraph.ts                 # 清除對話歷史
│
├── core/                          # ⭐ 核心配置層
│   ├── aws.ts                    # AWS 客戶端初始化（Bedrock、S3）
│   ├── cache.ts                  # S3 內容快取管理
│   ├── constants.ts              # 全局常數配置
│   └── main.ts                   # 應用啟動入口
│
├── modules/                       # ⭐ 功能模組（按業務功能划分）
│   ├── chat/                     # 聊天功能
│   │   ├── chat.ts              # 聊天處理邏輯
│   │   └── chatGraph.ts         # 聊天流程圖
│   │
│   ├── rag/                      # RAG（檢索增強生成）
│   │   └── rag.ts               # RAG 搜索和檢索邏輯
│   │
│   ├── detect/                   # 語言和情緒檢測
│   │   ├── detect.ts            # 檢測邏輯
│   │   └── detectGraph.ts       # 檢測流程圖
│   │
│   ├── translate/                # 翻譯和術語映射
│   │   ├── translate.ts         # 翻譯和術語處理
│   │   ├── translateGraph.ts    # 翻譯流程圖
│   │   └── terminologyGraph.ts  # 術語映射流程圖
│   │
│   ├── health/                   # 健康檢查
│   │   └── healthGraph.ts       # 健康檢查流程圖
│   │
│   └── process/                  # 流程處理
│       └── processGraph.ts      # 主流程圖
│
├── controllers/                   # ⭐ 控制器層（API 路由）
│   └── app.controller.ts         # HTTP 端點處理
│
└── services/                      # ⭐ 服務層（業務邏輯協調）
    └── graph.service.ts         # 圖表服務（調度各模組）
```

### 架構特點

#### 1. 分層設計
- **core/** - 跨模組的基礎設施（AWS 配置、常數、快取）
- **modules/** - 獨立的業務功能模組
- **controllers/** - HTTP API 入口
- **services/** - 業務邏輯協調者

#### 2. 功能模組化
- **chat** - 聊天相關的所有代碼
- **rag** - RAG 檢索相關的所有代碼
- **detect** - 語言和情緒檢測
- **translate** - 翻譯和術語映射
- **health** - 系統健康檢查
- **process** - 主流程處理

#### 3. 易於擴展
添加新功能時，只需在 `modules/` 中創建新文件夾：

```
modules/
├── ...
├── newfeature/              # 新功能模組
│   ├── newfeature.ts        # 功能實現
│   └── newfeatureGraph.ts   # 流程定義
└── ...
```

### 導入示例

**模組內部導入：**
```typescript
// modules/chat/chatGraph.ts
import { searchRelevantContent } from "../rag/rag";
```

**導入核心文件：**
```typescript
// modules/chat/chat.ts
import { bedrockRuntimeClient } from "../../core/aws";
```

**導入服務：**
```typescript
// controllers/app.controller.ts
import { GraphService } from "../services/graph.service";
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
