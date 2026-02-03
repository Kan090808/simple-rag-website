import express from "express";
import path from "path";
import multer from "multer";
import { CachedS3Content } from "./cache";
import { createChatGraph } from "./graphs/chatGraph";
import { createTranslateGraph } from "./graphs/translateGraph";
import { createDetectGraph } from "./graphs/detectGraph";
import { createTerminologyGraph } from "./graphs/terminologyGraph";
import { createClearGraph } from "./graphs/clearGraph";
import { createHealthGraph } from "./graphs/healthGraph";
import { HISTORY_MAX_MESSAGES, HISTORY_TTL_MS } from "./constants";

const app = express();
const port = Number(process.env.PORT || 5001);

app.use(express.json({ limit: "16mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 16 * 1024 * 1024 }
});

const s3Cache = new CachedS3Content(50);
const conversationHistory = new Map<string, { messages: any[]; updatedAt: number }>();
const chatGraph = createChatGraph(s3Cache);
const translateGraph = createTranslateGraph();
const detectGraph = createDetectGraph();
const terminologyGraph = createTerminologyGraph();
const clearGraph = createClearGraph(conversationHistory);
const healthGraph = createHealthGraph();

const getHistory = (sessionId: string): any[] => {
  const entry = conversationHistory.get(sessionId);
  if (!entry) {
    return [];
  }
  if (Date.now() - entry.updatedAt > HISTORY_TTL_MS) {
    conversationHistory.delete(sessionId);
    return [];
  }
  return entry.messages;
};

const setHistory = (sessionId: string, history: any[]): void => {
  const trimmedHistory = history.length > HISTORY_MAX_MESSAGES ? history.slice(-HISTORY_MAX_MESSAGES) : history;
  conversationHistory.set(sessionId, { messages: trimmedHistory, updatedAt: Date.now() });
};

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
  const startTime = Date.now();
  try {
    const sessionId = (req.body?.session_id || req.ip) as string;
    const message = (req.body?.message || "").trim();
    const model = (req.body?.model || "claude-3-haiku").trim();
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

    const history = getHistory(sessionId);
    const fallbackContent: any[] = [];
    if (imageBytes && imageFormat) {
      fallbackContent.push({
        image: {
          format: imageFormat,
          source: { bytes: imageBytes }
        }
      });
    }
    fallbackContent.push({ text: message });
    const fallbackMessages = [...history, { role: "user", content: fallbackContent }];

    const result = await chatGraph.invoke({
      sessionId,
      message,
      history,
      imageBytes,
      imageFormat,
      model,
      stream
    });

    const aiResponse = result.aiResponse || "";
    const messages = result.messages || [];
    const ragSources = result.ragSources || [];
    const ragContext = result.ragContext || "";
    const newHistory = [...messages, { role: "assistant", content: [{ text: aiResponse }] }];

    setHistory(sessionId, newHistory);

    const elapsed = (Date.now() - startTime) / 1000;
    const ragLog = `RAG源=${ragSources.length}, 知識庫長度=${ragContext ? ragContext.length : 0}`;
    console.log(
      `[性能] session=${sessionId}, 模型=${model}, 耗時=${elapsed.toFixed(2)}s, 字數=${aiResponse.length}, ${ragLog}`
    );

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

app.post("/api/clear", async (req, res) => {
  try {
    const sessionId = (req.body?.session_id || req.ip) as string;
    await clearGraph.invoke({ sessionId });
    console.log(`[${sessionId}] 對話歷史已清除`);
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

app.get("/api/health", async (_req, res) => {
  try {
    const result = await healthGraph.invoke({});
    return res.json(result);
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

app.post("/api/stream-chat", upload.single("image"), async (req, res) => {
  const startTime = Date.now();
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

    const history = getHistory(sessionId);
    const fallbackContent: any[] = [];
    if (imageBytes && imageFormat) {
      fallbackContent.push({
        image: {
          format: imageFormat,
          source: { bytes: imageBytes }
        }
      });
    }
    fallbackContent.push({ text: message });
    const fallbackMessages = [...history, { role: "user", content: fallbackContent }];

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.setTimeout(0);

    try {
      const streamIterator = await chatGraph.stream(
        {
          sessionId,
          message,
          history,
          imageBytes,
          imageFormat,
          model,
          stream: true
        },
        { streamMode: ["custom", "values"] }
      );

      let finalState: any = null;
      let streamedText = "";

      for await (const chunk of streamIterator as any) {
        if (Array.isArray(chunk) && chunk.length === 2) {
          const [mode, payload] = chunk;
          if (mode === "custom" && payload?.token) {
            streamedText += payload.token;
            res.write(`data: ${payload.token}\n\n`);
          }
          if (mode === "values") {
            finalState = payload;
          }
        } else if (chunk?.token) {
          streamedText += chunk.token;
          res.write(`data: ${chunk.token}\n\n`);
        } else if (chunk?.custom?.token) {
          streamedText += chunk.custom.token;
          res.write(`data: ${chunk.custom.token}\n\n`);
        } else if (chunk?.values) {
          finalState = chunk.values;
        }
      }

      const aiResponse = finalState?.aiResponse || streamedText;
      const messages = finalState?.messages || fallbackMessages;
      const ragSources = finalState?.ragSources || [];
      const ragContext = finalState?.ragContext || "";
      const newHistory = [...messages, { role: "assistant", content: [{ text: aiResponse }] }];
      setHistory(sessionId, newHistory);

      const elapsed = (Date.now() - startTime) / 1000;
      const ragLog = `RAG源=${ragSources.length}, 知識庫長度=${ragContext ? ragContext.length : 0}`;
      console.log(
        `[性能] session=${sessionId}, 模型=${model}, 耗時=${elapsed.toFixed(2)}s, 字數=${aiResponse.length}, ${ragLog}`
      );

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

    const result = await translateGraph.invoke({
      text,
      sourceLanguage,
      targetLanguage,
      model
    });

    const elapsed = (Date.now() - startTime) / 1000;

    return res.json({
      success: true,
      original: text,
      translated: result.translatedText,
      source_language: sourceLanguage,
      target_language: targetLanguage,
      model,
      terminology_count: result.terminologyCount,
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

    const result = await detectGraph.invoke({ text, model });
    const elapsed = (Date.now() - startTime) / 1000;

    return res.json({
      success: true,
      original: text,
      detected_language: result.detectedLanguage,
      tone_mood: result.toneMood,
      model,
      elapsed_ms: Math.round(elapsed * 1000)
    });
  } catch (error) {
    console.log(`檢測 API 錯誤: ${error}`);
    return res.status(500).json({ error: String(error) });
  }
});

app.get("/api/terminology", (_req, res) => {
  return terminologyGraph
    .invoke({ action: "get" })
    .then((result: any) =>
      res.json({
        success: true,
        mappings: result.mappings || {},
        count: Object.keys(result.mappings || {}).length
      })
    )
    .catch((error: any) => res.status(500).json({ error: String(error) }));
});

app.post("/api/terminology", (req, res) => {
  const original = (req.body?.original || "").trim();
  const translated = (req.body?.translated || "").trim();

  return terminologyGraph
    .invoke({ action: "add", original, translated })
    .then((result: any) =>
      res.json({
        success: true,
        message: result.message,
        mappings: result.mappings || {}
      })
    )
    .catch((error: any) => {
      console.log(`專有名詞更新錯誤: ${error}`);
      return res.status(400).json({ error: String(error.message || error) });
    });
});

app.delete("/api/terminology", (req, res) => {
  const original = (req.body?.original || "").trim();

  return terminologyGraph
    .invoke({ action: "delete", original })
    .then((result: any) =>
      res.json({
        success: true,
        message: result.message,
        mappings: result.mappings || {}
      })
    )
    .catch((error: any) => {
      const statusCode = error.statusCode || 500;
      console.log(`刪除專有名詞錯誤: ${error}`);
      return res.status(statusCode).json({ error: String(error.message || error) });
    });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`* Running on http://0.0.0.0:${port}`);
});
