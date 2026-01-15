# Bedrock Claude Agent - AWS S3 RAG 系統

支持文字、圖片、System Prompt 和 RAG（檢索增強生成）的 AWS Bedrock Claude Agent 系統。

## 功能特性

- ✅ 支持文字和圖片輸入
- ✅ 自定義 System Prompt
- ✅ AWS S3 RAG 文件檢索
- ✅ 支持多個 S3 文件來源
- ✅ Web 介面和命令行界面
- ✅ 對話歷史管理

## 系統要求

- Python 3.8+
- AWS 憑證配置（AWS CLI 或環境變數）
- AWS Bedrock 和 S3 訪問權限

## 安裝依賴

```bash
pip install -r requirements.txt
```

## 運行方式

### 方法 1: 運行網頁應用

網頁應用提供友好的用戶界面，支持文字、圖片輸入和實時對話。

```bash
python app.py
```

訪問 `http://localhost:5000` 打開網頁介面。

**功能：**
- 文字對話
- 圖片上傳和分析
- 對話歷史
- RAG 文件自動檢索

### 方法 2: 運行命令行腳本

直接在命令行運行 Python 腳本，支持純文字和圖片分析。

```bash
python first-agent.py
```

**交互流程：**
1. 輸入用戶問題
2. AI 返回回應
3. 可選：輸入圖片路徑進行圖片分析

**特點：**
- 固定的系統 Prompt
- 自動加載多個 S3 文件作為 RAG 內容
- 簡化的交互界面

## 配置說明

### 網頁應用（app.py）

編輯 `app.py` 中的 S3 配置：

```python
bucket = "bedrock.biatalk.cc"
prefix = "documents/"
```

### 命令行應用（first-agent.py）

編輯 `first-agent.py` 中的 RAG 配置：

```python
rag_sources = [
    {
        "bucket": "bedrock.biatalk.cc",
        "keys": ["1113.txt", "1205.txt"]  # 指定具體文件
    },
]
```

**支持的配置方式：**

1. **指定具體文件**（推薦）：
   ```python
   {"bucket": "bucket-name", "keys": ["file1.txt", "file2.txt"]}
   ```

2. **按前綴列出**：
   ```python
   {"bucket": "bucket-name", "prefix": "path/"}
   ```

3. **多個來源**：
   ```python
   rag_sources = [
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
├── app.py                 # Flask 網頁應用
├── first-agent.py         # 命令行腳本
├── requirements.txt       # Python 依賴
├── README.md             # 本文件
└── templates/
    └── index.html        # 網頁前端
```

## 常見問題

### 1. 導入錯誤：ModuleNotFoundError: No module named 'boto3'

**解決：** 安裝依賴
```bash
pip install -r requirements.txt
```

### 2. AWS 認證錯誤

**解決：** 檢查 AWS 憑證配置
```bash
aws sts get-caller-identity
```

### 3. S3 訪問拒絕

**解決：** 確保 IAM 用戶有 S3 和 Bedrock 訪問權限

## 使用示例

### 網頁應用例子

1. 訪問 `http://localhost:5000`
2. 在文字框輸入問題
3. 點擊「發送」
4. 查看 AI 回應（會自動引用 S3 RAG 文件內容）

### 命令行例子

```
🤖 Bedrock Claude Agent - 支持文字、圖片、Prompt、RAG
==================================================
You: 客服系統的工作流程是什麼？
AI: [根據 S3 檔案內容回覆...]

輸入圖片路徑 (留空跳過): /path/to/image.jpg
關於圖片的問題: 這個圖片裡有什麼？
AI: [圖片分析結果...]
```

## 技術棧

- **後端框架**: Flask
- **AI 模型**: Claude 3 Haiku (Bedrock)
- **文件存儲**: AWS S3
- **RAG**: AWS Knowledge Base / S3
- **語言**: Python 3.8+

## 許可證

MIT License

## 支持

如有問題，請檢查 AWS 配置和依賴安裝。
