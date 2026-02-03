import { Injectable } from "@nestjs/common";
import { CachedS3Content } from "../core/cache";
import { createChatGraph } from "../modules/chat/chatGraph";
import { createTranslateGraph } from "../modules/translate/translateGraph";
import { createDetectGraph } from "../modules/detect/detectGraph";
import { createProcessGraph } from "../modules/process/processGraph";
import { createTerminologyGraph } from "../modules/translate/terminologyGraph";
import { createClearGraph } from "../clearGraph";
import { createHealthGraph } from "../modules/health/healthGraph";
import { DetectedLanguage } from "../modules/detect/detect";
import { HISTORY_MAX_MESSAGES, HISTORY_TTL_MS } from "../core/constants";

@Injectable()
export class GraphService {
  private readonly s3Cache = new CachedS3Content(50);
  private readonly conversationHistory = new Map<string, { messages: any[]; updatedAt: number }>();
  private readonly chatGraph = createChatGraph(this.s3Cache);
  private readonly translateGraph = createTranslateGraph();
  private readonly detectGraph = createDetectGraph();
  private readonly processGraph = createProcessGraph();
  private readonly terminologyGraph = createTerminologyGraph();
  private readonly clearGraph = createClearGraph(this.conversationHistory);
  private readonly healthGraph = createHealthGraph();

  getHistory(sessionId: string): any[] {
    const entry = this.conversationHistory.get(sessionId);
    if (!entry) {
      return [];
    }
    if (Date.now() - entry.updatedAt > HISTORY_TTL_MS) {
      this.conversationHistory.delete(sessionId);
      return [];
    }
    return entry.messages;
  }

  setHistory(sessionId: string, history: any[]): void {
    const trimmedHistory = history.length > HISTORY_MAX_MESSAGES ? history.slice(-HISTORY_MAX_MESSAGES) : history;
    this.conversationHistory.set(sessionId, { messages: trimmedHistory, updatedAt: Date.now() });
  }

  async clearHistory(sessionId: string): Promise<void> {
    await this.clearGraph.invoke({ sessionId });
  }

  async health(): Promise<any> {
    return this.healthGraph.invoke({});
  }

  async chat(params: {
    sessionId: string;
    message: string;
    model: string;
    stream: boolean;
    imageBytes?: Uint8Array | null;
    imageFormat?: string | null;
  }): Promise<{
    aiResponse: string;
    ragSources: any[];
    ragContext: string;
    newHistory: any[];
    elapsed: number;
  }> {
    const startTime = Date.now();
    const history = this.getHistory(params.sessionId);
    const result = await this.chatGraph.invoke({
      sessionId: params.sessionId,
      message: params.message,
      history,
      imageBytes: params.imageBytes || null,
      imageFormat: params.imageFormat || null,
      model: params.model,
      stream: params.stream
    });

    const aiResponse = result.aiResponse || "";
    const messages = result.messages || [];
    const ragSources = result.ragSources || [];
    const ragContext = result.ragContext || "";
    const newHistory = [...messages, { role: "assistant", content: [{ text: aiResponse }] }];

    this.setHistory(params.sessionId, newHistory);

    const elapsed = (Date.now() - startTime) / 1000;
    const ragLog = `RAG源=${ragSources.length}, 知識庫長度=${ragContext ? ragContext.length : 0}`;
    console.log(
      `[性能] session=${params.sessionId}, 模型=${params.model}, 耗時=${elapsed.toFixed(2)}s, 字數=${aiResponse.length}, ${ragLog}`
    );

    return { aiResponse, ragSources, ragContext, newHistory, elapsed };
  }

  async streamChat(params: {
    sessionId: string;
    message: string;
    model: string;
    imageBytes?: Uint8Array | null;
    imageFormat?: string | null;
    onToken: (token: string) => void;
  }): Promise<{ aiResponse: string; newHistory: any[]; ragSources: any[]; ragContext: string; elapsed: number }> {
    const startTime = Date.now();
    const history = this.getHistory(params.sessionId);

    const fallbackContent: any[] = [];
    if (params.imageBytes && params.imageFormat) {
      fallbackContent.push({
        image: {
          format: params.imageFormat,
          source: { bytes: params.imageBytes }
        }
      });
    }
    fallbackContent.push({ text: params.message });
    const fallbackMessages = [...history, { role: "user", content: fallbackContent }];

    const streamIterator = await this.chatGraph.stream(
      {
        sessionId: params.sessionId,
        message: params.message,
        history,
        imageBytes: params.imageBytes || null,
        imageFormat: params.imageFormat || null,
        model: params.model,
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
          params.onToken(payload.token);
        }
        if (mode === "values") {
          finalState = payload;
        }
      } else if (chunk?.token) {
        streamedText += chunk.token;
        params.onToken(chunk.token);
      } else if (chunk?.custom?.token) {
        streamedText += chunk.custom.token;
        params.onToken(chunk.custom.token);
      } else if (chunk?.values) {
        finalState = chunk.values;
      }
    }

    const aiResponse = finalState?.aiResponse || streamedText;
    const messages = finalState?.messages || fallbackMessages;
    const ragSources = finalState?.ragSources || [];
    const ragContext = finalState?.ragContext || "";
    const newHistory = [...messages, { role: "assistant", content: [{ text: aiResponse }] }];
    this.setHistory(params.sessionId, newHistory);

    const elapsed = (Date.now() - startTime) / 1000;
    const ragLog = `RAG源=${ragSources.length}, 知識庫長度=${ragContext ? ragContext.length : 0}`;
    console.log(
      `[性能] session=${params.sessionId}, 模型=${params.model}, 耗時=${elapsed.toFixed(2)}s, 字數=${aiResponse.length}, ${ragLog}`
    );

    return { aiResponse, newHistory, ragSources, ragContext, elapsed };
  }

  async translate(params: {
    text: string;
    sourceLanguage: string;
    targetLanguage: string;
    model: string;
  }): Promise<{ translatedText: string; terminologyCount: number }> {
    const result = await this.translateGraph.invoke({
      text: params.text,
      sourceLanguage: params.sourceLanguage,
      targetLanguage: params.targetLanguage,
      model: params.model
    });

    return {
      translatedText: result.translatedText || "",
      terminologyCount: result.terminologyCount || 0
    };
  }

  async detect(params: { text: string; model: string }): Promise<{ detectedLanguages: DetectedLanguage[]; toneMood: string }> {
    const result = await this.detectGraph.invoke({
      text: params.text,
      model: params.model
    });

    return {
      detectedLanguages: result.detectedLanguages || [],
      toneMood: result.toneMood || ""
    };
  }

  async terminologyGet(): Promise<Record<string, string>> {
    const result = await this.terminologyGraph.invoke({ action: "get" });
    return result.mappings || {};
  }

  async terminologyAdd(original: string, translated: string): Promise<{ message: string; mappings: Record<string, string> }> {
    const result = await this.terminologyGraph.invoke({ action: "add", original, translated });
    return { message: result.message || "", mappings: result.mappings || {} };
  }

  async terminologyDelete(original: string): Promise<{ message: string; mappings: Record<string, string> }> {
    const result = await this.terminologyGraph.invoke({ action: "delete", original });
    return { message: result.message || "", mappings: result.mappings || {} };
  }

  /**
   * 统一处理翻译和检测
   * @param text 输入文本
   * @param model 模型
   * @param needTranslate 是否需要翻译
   * @param sourceLanguage 源语言（翻译时使用）
   * @param targetLanguage 目标语言（翻译时使用）
   * @param needDetect 是否需要检测语言和语气
   */
  async process(params: {
    text: string;
    model?: string;
    needTranslate?: boolean;
    sourceLanguage?: string;
    targetLanguage?: string;
    needDetect?: boolean;
  }): Promise<{
    translatedText: string;
    terminologyCount: number;
    detectedLanguages: DetectedLanguage[];
    toneMood: string;
  }> {
    const result = await this.processGraph.invoke({
      text: params.text,
      model: params.model || "claude-3-haiku",
      needTranslate: params.needTranslate || false,
      sourceLanguage: params.sourceLanguage || "auto",
      targetLanguage: params.targetLanguage || "zh-TW",
      needDetect: params.needDetect || false
    });

    return {
      translatedText: result.translatedText || "",
      terminologyCount: result.terminologyCount || 0,
      detectedLanguages: result.detectedLanguages || [],
      toneMood: result.toneMood || ""
    };
  }

}
