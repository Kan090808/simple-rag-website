import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { bedrockRuntimeClient } from "./aws";

export interface DetectResult {
  detected_language: string;
  tone_mood: string;
}

export const detectLanguageAndMood = async (
  text: string,
  model = "claude-3-haiku"
): Promise<DetectResult> => {
  const modelMap: Record<string, string> = {
    "claude-3-haiku": "anthropic.claude-3-haiku-20240307-v1:0",
    "nova-lite": "amazon.nova-lite-v1:0"
  };
  const modelId = modelMap[model] || "anthropic.claude-3-haiku-20240307-v1:0";

  const systemPrompt = `你是一個專業的語言和情感分析專家。\n\n【任務】\n請完成以下兩項任務：\n1. 檢測文本使用的語言\n2. 分析文本的語氣和心情\n\n【回答格式】\n請按照以下格式回答（必須完全按照此格式，用 === 分隔）：\n\n[語言]\n<檢測到的語言名稱，例如：繁體中文、英文、日文等>\n\n[語氣心情]\n<語氣和心情的描述，例如：親切溫暖、嚴肅正式、詼諧幽默、傷感憂鬱、中立客觀等>\n\n【語言檢測指南】\n- 準確識別文本的語言（繁體中文、簡體中文、英文、日文、韓文、法文、德文、西班牙文等）\n- 如果是混合語言，請識別主要語言\n- 要注意方言和地域特色\n\n【語氣心情分析指南】\n- 分析整體的情感基調\n- 考慮語氣、詞彙選擇、標點符號等因素\n- 簡明扼要地描述心情狀態\n- 可以使用多個詞語組合來描述複雜的情緒\n\n【重要提示】\n- 只輸出上述格式的結果\n- 語言名稱要清楚明確\n- 心情描述要簡潔但準確\n`;

  try {
    const response = await bedrockRuntimeClient.send(
      new ConverseCommand({
        modelId,
        messages: [
          {
            role: "user",
            content: [{ text: `請檢測以下文本的語言和分析其語氣心情：\n\n${text}` }]
          }
        ],
        system: [{ text: systemPrompt }],
        inferenceConfig: {
          maxTokens: 512,
          temperature: 0.1
        }
      })
    );

    const responseText = response.output?.message?.content?.[0]?.text || "";

    let detectedLanguage = "";
    let toneMood = "";

    const sections = responseText.split("[");
    for (const section of sections) {
      if (section.startsWith("語言]")) {
        let value = section.replace("語言]", "").trim();
        if (value.includes("[")) {
          value = value.split("[")[0].trim();
        }
        detectedLanguage = value;
      } else if (section.startsWith("語氣心情]")) {
        let value = section.replace("語氣心情]", "").trim();
        if (value.includes("[")) {
          value = value.split("[")[0].trim();
        }
        toneMood = value;
      }
    }

    return {
      detected_language: detectedLanguage,
      tone_mood: toneMood
    };
  } catch (error) {
    console.log(`檢測錯誤: ${error}`);
    throw error;
  }
};
