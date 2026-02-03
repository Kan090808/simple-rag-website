import express from "express";
import path from "path";
import multer from "multer";
import { CachedS3Content } from "./cache";
import { createChatHandler } from "./chat";
import { SYSTEM_PROMPT, S3_RAG_SOURCES } from "./constants";
import { searchRelevantContent } from "./rag";
import { bedrockRuntimeClient } from "./aws";
import { ConverseStreamCommand } from "@aws-sdk/client-bedrock-runtime";
import { translate, terminologyMapper } from "./translate";
import { detectLanguageAndMood } from "./detect";

const app = express();
const port = Number(process.env.PORT || 5001);

app.use(express.json({ limit: "16mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 16 * 1024 * 1024 }
});

const s3Cache = new CachedS3Content(50);
const chatHandler = createChatHandler(s3Cache);
const conversationHistory = new Map<string, any[]>();

const getImageFormat = (filename: string): string => {
  const ext = path.extname(filename).toLowerCase();
  const formats: Record<string, string> = {
    ".jpg": "jpeg",
    ".jpeg": "jpeg",
    ".png": "png",
    ".gif": "gif",
    ".webp": "webp"
  };
  return formats[ext] || "jpeg";
};

app.get("/", (_req, res) => {
  res.sendFile(path.join(process.cwd(), "templates", "index.html"));
});

app.post("/api/chat", upload.single("image"), async (req, res) => {
  try {
    const sessionId = (req.body?.session_id || req.ip) as string;
    const message = (req.body?.message || "").trim();
    const model = (req.body?.model || "claude-3-haiku").trim();
    const stream = String(req.body?.stream || "false").toLowerCase() === "true";

    if (!message) {
      return res.status(400).json({ error: "訊息不能為空" });
    }

    let imageBytes: Uint8Array | null = null;
    let imageFormat: string | null = null;

    if (req.file && req.file.originalname) {
      imageBytes = req.file.buffer;
      imageFormat = getImageFormat(req.file.originalname);
      console.log(`[${sessionId}] 圖片上傳: ${req.file.originalname}`);
    }

    const history = conversationHistory.get(sessionId) || [];

    const { aiResponse, newHistory, ragSources, elapsed } = await chatHandler(
      sessionId,
      message,
      imageBytes,
      imageFormat,
      history,
      stream,
      model
    );

    conversationHistory.set(sessionId, newHistory);

    return res.json({
      success: true,
      session_id: sessionId,
      message,
      response: aiResponse,
      model,
      has_image: Boolean(imageBytes),
      rag_sources: ragSources,
      history_length: newHistory.length,
      elapsed_ms: Math.round(elapsed * 1000)
    });
  } catch (error) {
    console.log(`API 錯誤: ${error}`);
    return res.status(500).json({ error: String(error) });
  }
});

app.post("/api/clear", (req, res) => {
  try {
    const sessionId = (req.body?.session_id || req.ip) as string;
    if (conversationHistory.has(sessionId)) {
      conversationHistory.delete(sessionId);
    }
    console.log(`[${sessionId}] 對話歷史已清除`);
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

app.get("/api/health", (_req, res) => {
  return res.json({
    status: "healthy",
    service: "Bedrock Agent Core",
    optimizations: [
      "S3 內存緩存 (50 項 LRU)",
      "精簡 System Prompt",
      "優化 RAG 檢索",
      "流式響應支持",
      "並發 S3 處理",
      "性能監控"
    ]
  });
});

app.post("/api/stream-chat", upload.single("image"), async (req, res) => {
  try {
    const sessionId = (req.body?.session_id || req.ip) as string;
    const message = (req.body?.message || "").trim();

    if (!message) {
      return res.status(400).json({ error: "訊息不能為空" });
    }

    let imageBytes: Uint8Array | null = null;
    let imageFormat: string | null = null;

    if (req.file && req.file.originalname) {
      imageBytes = req.file.buffer;
      imageFormat = getImageFormat(req.file.originalname);
    }

    const history = conversationHistory.get(sessionId) || [];

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.setTimeout(0);

    try {
      const content: any[] = [];
      if (imageBytes && imageFormat) {
        content.push({
          image: {
            format: imageFormat,
            source: { bytes: imageBytes }
          }
        });
      }
      content.push({ text: message });

      const messages = [...history, { role: "user", content }];
      const { context: ragContext } = await searchRelevantContent(message, S3_RAG_SOURCES, s3Cache);

      const system = [{ text: SYSTEM_PROMPT }];
      if (ragContext) {
        const ragText = `\n\n【開始 - Letstalk 官方知識庫】\n${ragContext}\n【結束 - 官方知識庫】\n\n⚠️  你 MUST 只從上方的【官方知識庫】中提取答案。如果知識庫中沒有提到的內容，你不能回答。`;
        system[0].text += ragText;
      }

      const response = await bedrockRuntimeClient.send(
        new ConverseStreamCommand({
          modelId: "anthropic.claude-3-haiku-20240307-v1:0",
          messages,
          system,
          inferenceConfig: { maxTokens: 1024, temperature: 0.1 }
        })
      );

      const streamResponse = (response as any).stream || [];
      let aiResponse = "";
      for await (const event of streamResponse) {
        const token = event?.contentBlockDelta?.delta?.text;
        if (token) {
          aiResponse += token;
          res.write(`data: ${token}\n\n`);
        }
      }

      const newHistory = [...messages, { role: "assistant", content: [{ text: aiResponse }] }];
      conversationHistory.set(sessionId, newHistory);

      res.write("data: [完成]\n\n");
      return res.end();
    } catch (error) {
      res.write(`data: [錯誤: ${String(error)}]\n\n`);
      return res.end();
    }
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

app.post("/api/translate", async (req, res) => {
  const startTime = Date.now();
  try {
    const text = (req.body?.text || "").trim();
    const sourceLanguage = req.body?.source_language || "auto";
    const targetLanguage = req.body?.target_language || "zh-TW";
    const model = (req.body?.model || "claude-3-haiku").trim();

    if (!text) {
      return res.status(400).json({ error: "文本不能為空" });
    }

    console.log(`[翻譯] ${model}: ${sourceLanguage} -> ${targetLanguage}: ${text.slice(0, 100)}...`);

    const translatedText = await translate(
      text,
      sourceLanguage,
      targetLanguage,
      null,
      model
    );

    const elapsed = (Date.now() - startTime) / 1000;

    return res.json({
      success: true,
      original: text,
      translated: translatedText,
      source_language: sourceLanguage,
      target_language: targetLanguage,
      model,
      terminology_count: Object.keys(terminologyMapper.getAllMappings()).length,
      elapsed_ms: Math.round(elapsed * 1000)
    });
  } catch (error) {
    console.log(`翻譯 API 錯誤: ${error}`);
    return res.status(500).json({ error: String(error) });
  }
});

app.post("/api/detect", async (req, res) => {
  const startTime = Date.now();
  try {
    const text = (req.body?.text || "").trim();
    const model = (req.body?.model || "claude-3-haiku").trim();

    if (!text) {
      return res.status(400).json({ error: "文本不能為空" });
    }

    console.log(`[檢測] ${model}: 文本: ${text.slice(0, 100)}...`);

    const result = await detectLanguageAndMood(text, model);
    const elapsed = (Date.now() - startTime) / 1000;

    return res.json({
      success: true,
      original: text,
      detected_language: result.detected_language,
      tone_mood: result.tone_mood,
      model,
      elapsed_ms: Math.round(elapsed * 1000)
    });
  } catch (error) {
    console.log(`檢測 API 錯誤: ${error}`);
    return res.status(500).json({ error: String(error) });
  }
});

app.get("/api/terminology", (_req, res) => {
  try {
    const mappings = terminologyMapper.getAllMappings();
    return res.json({
      success: true,
      mappings,
      count: Object.keys(mappings).length
    });
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

app.post("/api/terminology", (req, res) => {
  try {
    const original = (req.body?.original || "").trim();
    const translated = (req.body?.translated || "").trim();

    if (!original || !translated) {
      return res.status(400).json({ error: "原文和翻譯不能為空" });
    }

    terminologyMapper.addTerm(original, translated);

    return res.json({
      success: true,
      message: `已新增: ${original} -> ${translated}`,
      mappings: terminologyMapper.getAllMappings()
    });
  } catch (error) {
    console.log(`專有名詞更新錯誤: ${error}`);
    return res.status(500).json({ error: String(error) });
  }
});

app.delete("/api/terminology", (req, res) => {
  try {
    const original = (req.body?.original || "").trim();
    if (!original) {
      return res.status(400).json({ error: "專有名詞不能為空" });
    }

    const mappings = terminologyMapper.getAllMappings();
    if (!Object.prototype.hasOwnProperty.call(mappings, original)) {
      return res.status(404).json({ error: "專有名詞不存在" });
    }

    delete mappings[original];
    terminologyMapper.overwriteMappings(mappings);

    return res.json({
      success: true,
      message: `已刪除: ${original}`,
      mappings: terminologyMapper.getAllMappings()
    });
  } catch (error) {
    console.log(`刪除專有名詞錯誤: ${error}`);
    return res.status(500).json({ error: String(error) });
  }
});

app.listen(port, "0.0.0.0", () => {
  console.log(`* Running on http://0.0.0.0:${port}`);
});
