import { StateGraph, Annotation, START, END, getWriter } from "@langchain/langgraph";
import { ConverseCommand, ConverseStreamCommand } from "@aws-sdk/client-bedrock-runtime";
import { bedrockRuntimeClient } from "../../core/aws";
import { CachedS3Content } from "../../core/cache";
import { SYSTEM_PROMPT, S3_RAG_SOURCES, NOVA_LITE_STRICT_PROMPT } from "../../core/constants";
import { searchRelevantContent } from "../rag/rag";

const lastValue = <T>(defaultValue: T) => ({
  reducer: (_left: T, right: T) => right,
  default: () => defaultValue
});

export const ChatState = Annotation.Root({
  sessionId: Annotation<string>(lastValue("")),
  message: Annotation<string>(lastValue("")),
  history: Annotation<any[]>(lastValue([])),
  imageBytes: Annotation<any>(lastValue(null)),
  imageFormat: Annotation<string | null>(lastValue(null)),
  model: Annotation<string>(lastValue("claude-3-haiku")),
  stream: Annotation<boolean>(lastValue(false)),
  messages: Annotation<any[]>(lastValue([])),
  ragContext: Annotation<string>(lastValue("")),
  ragSources: Annotation<any[]>(lastValue([])),
  aiResponse: Annotation<string>(lastValue(""))
});

const buildMessages = async (state: any) => {
  const content: any[] = [];
  if (state.imageBytes && state.imageFormat) {
    content.push({
      image: {
        format: state.imageFormat,
        source: { bytes: state.imageBytes }
      }
    });
  }
  content.push({ text: state.message });

  const messages = [...(state.history || []), { role: "user", content }];
  return { messages };
};

const makeRagNode = (cache: CachedS3Content) => {
  return async (state) => {
    const { context, ragSources } = await searchRelevantContent(
      state.message,
      S3_RAG_SOURCES,
      cache
    );
    return { ragContext: context, ragSources };
  };
};

const callModel = async (state: any, config?: any) => {
  const modelMap: Record<string, string> = {
    "claude-3-haiku": "anthropic.claude-3-haiku-20240307-v1:0",
    "nova-lite": "amazon.nova-lite-v1:0"
  };
  const modelId = modelMap[state.model] || "anthropic.claude-3-haiku-20240307-v1:0";

  const systemText = state.model === "nova-lite"
    ? `${SYSTEM_PROMPT}\n\n${NOVA_LITE_STRICT_PROMPT}`
    : SYSTEM_PROMPT;
  const system = [{ text: systemText }];
  if (state.ragContext && state.ragContext.trim()) {
    const ragText = state.model === "nova-lite"
      ? `\n\n【官方知識庫 - 逐詞對照】\n${state.ragContext}\n【知識庫結束】\n\n🔴 CRITICAL: 你必須逐詞檢查上方知識庫。\n✓ 知識庫有明確提及 → 直接回覆該內容\n✗ 知識庫無相關提及 → 唯一回答：很抱歉，我無法找到相關信息。我為您轉接真人客服。\n禁止推論、綜合、補充任何知識庫外的信息。`
      : `\n\n【開始 - Letstalk 官方知識庫】\n${state.ragContext}\n【結束 - 官方知識庫】\n\n⚠️  你 MUST 只從上方的【官方知識庫】中提取答案。如果知識庫中沒有提到的內容，你不能回答。`;
    system[0].text += ragText;
    console.log(`[RAG] ✅ 成功添加知識庫 (${state.ragContext.length} 字符)`);
  } else {
    console.log("[RAG] ⚠️  沒有找到相關知識庫內容，模型無法基於知識庫回答");
  }
  console.log(`[DEBUG] 系統提示字數=${system[0].text.length}`);

  let aiResponse = "";
  const writer = getWriter(config);
  const shouldStream = Boolean(writer) || state.stream;

  if (shouldStream) {
    const temperature = state.model === "nova-lite" ? 0.05 : 0.1;
    const response = await bedrockRuntimeClient.send(
      new ConverseStreamCommand({
        modelId,
        messages: state.messages,
        system,
        inferenceConfig: {
          maxTokens: 1024,
          temperature
        }
      })
    );

    const streamResponse = (response as any).stream || [];
    for await (const event of streamResponse) {
      const token = event?.contentBlockDelta?.delta?.text;
      if (token) {
        aiResponse += token;
        if (writer) {
          writer({ token });
        }
      }
    }
  } else {
    const temperature = state.model === "nova-lite" ? 0.05 : 0.1;
    const response = await bedrockRuntimeClient.send(
      new ConverseCommand({
        modelId,
        messages: state.messages,
        system,
        inferenceConfig: {
          maxTokens: 1024,
          temperature
        }
      })
    );
    aiResponse = response.output?.message?.content?.[0]?.text || "";
  }

  return { aiResponse };
};

export const createChatGraph = (cache: CachedS3Content) => {
  return new StateGraph(ChatState)
    .addNode("buildMessages", buildMessages)
    .addNode("ragLookup", makeRagNode(cache))
    .addNode("callModel", callModel)
    .addEdge(START, "buildMessages")
    .addEdge("buildMessages", "ragLookup")
    .addEdge("ragLookup", "callModel")
    .addEdge("callModel", END)
    .compile();
};
