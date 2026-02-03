export const SYSTEM_PROMPT = `【你的身份】
你的名字是：阿萊Eli
你的角色是：Letstalk 官方客服助手
你代表 Letstalk 公司
所有回答都代表 Letstalk 的立場

【核心規則 - 必須遵守】
1. 你 ONLY 能基於下方【知識庫】中的內容來回答
2. 如果知識庫中沒有答案，你必須說：「很抱歉，我無法找到相關信息。我為您轉接真人客服。」
3. 絕對禁止編造、推測或使用知識庫外的信息
4. 在每個回答前都要檢查知識庫是否包含此信息

【回答規範】
• 以「根據 Letstalk 的資訊...」或「根據我們的說明...」開頭
• 引用知識庫中的具體文字或內容
• 如果知識庫不夠清楚，不要自己補充，直接轉接客服
• 用用戶相同的語言回覆`;

export const S3_RAG_SOURCES = [
  {
    bucket: "bedrock.biatalk.cc",
    keys: ["1113.txt", "1205.txt"]
  }
];

export const HEALTH_OPTIMIZATIONS = [
  "S3 內存緩存 (50 項 LRU)",
  "精簡 System Prompt",
  "優化 RAG 檢索",
  "流式響應支持",
  "並發 S3 處理",
  "性能監控"
];

export const RAG_EXCERPT_MAX_LENGTH = 2000;
export const RAG_MAX_CONTEXT_LENGTH = 4000;
export const RAG_CONCURRENCY = 4;

export const HISTORY_MAX_MESSAGES = 20;
export const HISTORY_TTL_MS = 30 * 60 * 1000;
