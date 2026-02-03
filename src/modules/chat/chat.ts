import { ConverseCommand, ConverseStreamCommand } from "@aws-sdk/client-bedrock-runtime";
import { bedrockRuntimeClient } from "../../core/aws";
import { CachedS3Content } from "../../core/cache";
import { SYSTEM_PROMPT, S3_RAG_SOURCES } from "../../core/constants";
import { searchRelevantContent, RagSourceWithContent } from "../rag/rag";

export interface ChatResult {
  aiResponse: string;
  newHistory: any[];
  ragSources: RagSourceWithContent[];
  elapsed: number;
}

export const createChatHandler = (cache: CachedS3Content) => {
  return async (
    sessionId: string,
    message: string,
    imageBytes?: Uint8Array | null,
    imageFormat?: string | null,
    history: any[] = [],
    stream = false,
    model = "claude-3-haiku"
  ): Promise<ChatResult> => {
    const startTime = Date.now();

    const modelMap: Record<string, string> = {
      "claude-3-haiku": "anthropic.claude-3-haiku-20240307-v1:0",
      "nova-lite": "amazon.nova-lite-v1:0"
    };
    const modelId = modelMap[model] || "anthropic.claude-3-haiku-20240307-v1:0";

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

    const { context: ragContext, ragSources } = await searchRelevantContent(
      message,
      S3_RAG_SOURCES,
      cache
    );

    const system = [{ text: SYSTEM_PROMPT }];
    if (ragContext && ragContext.trim()) {
      const ragText = `\n\n【開始 - Letstalk 官方知識庫】\n${ragContext}\n【結束 - 官方知識庫】\n\n⚠️  你 MUST 只從上方的【官方知識庫】中提取答案。如果知識庫中沒有提到的內容，你不能回答。`;
      system[0].text += ragText;
      console.log(`[RAG] ✅ 成功添加知識庫 (${ragContext.length} 字符)`);
    } else {
      console.log("[RAG] ⚠️  沒有找到相關知識庫內容，模型無法基於知識庫回答");
    }

    let aiResponse = "";
    try {
      if (stream) {
        const response = await bedrockRuntimeClient.send(
          new ConverseStreamCommand({
            modelId,
            messages,
            system,
            inferenceConfig: {
              maxTokens: 1024,
              temperature: 0.1
            }
          })
        );

        const streamResponse = (response as any).stream || [];
        for await (const event of streamResponse) {
          const delta = event?.contentBlockDelta?.delta?.text;
          if (delta) {
            aiResponse += delta;
          }
        }
      } else {
        const response = await bedrockRuntimeClient.send(
          new ConverseCommand({
            modelId,
            messages,
            system,
            inferenceConfig: {
              maxTokens: 1024,
              temperature: 0.1
            }
          })
        );
        aiResponse = response.output?.message?.content?.[0]?.text || "";
      }
    } catch (error) {
      console.log(`流式 API 失敗，降級到普通 API: ${error}`);
      const response = await bedrockRuntimeClient.send(
        new ConverseCommand({
          modelId,
          messages,
          system,
          inferenceConfig: {
            maxTokens: 1024,
            temperature: 0.1
          }
        })
      );
      aiResponse = response.output?.message?.content?.[0]?.text || "";
    }

    const newHistory = [...messages, { role: "assistant", content: [{ text: aiResponse }] }];
    const elapsed = (Date.now() - startTime) / 1000;

    const ragLog = `RAG源=${ragSources.length}, 知識庫長度=${ragContext ? ragContext.length : 0}`;
    console.log(
      `[性能] session=${sessionId}, 模型=${model}, 耗時=${elapsed.toFixed(2)}s, 字數=${aiResponse.length}, ${ragLog}`
    );
    console.log(`[DEBUG] 系統提示字數=${system[0].text.length}`);

    return { aiResponse, newHistory, ragSources, elapsed };
  };
};
