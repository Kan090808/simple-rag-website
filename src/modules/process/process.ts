import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { bedrockRuntimeClient } from "../../core/aws";

export interface DetectedLanguage {
  language: string;
  percentage: number;
}

export interface DetectResult {
  detected_languages: DetectedLanguage[];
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

  const systemPrompt = `你是一個專業的語言和情感分析專家。\n\n【任務】\n請完成以下兩項任務：\n1. 檢測文本中包含的所有語言及其比例\n2. 分析文本的語氣和心情\n\n【回答格式】\n請按照以下格式回答（必須完全按照此格式）：\n\n[語言]\n<語言名稱>: <百分比>%\n<語言名稱>: <百分比>%\n...\n（按比例從高到低排序，總計必須為100%）\n\n[語氣心情]\n<語氣和心情的描述，例如：親切溫暖、嚴肅正式、詼諧幽默、傷感憂鬱、中立客觀等>\n\n【語言檢測指南】\n- 準確識別文本中所有出現的語言（繁體中文、簡體中文、英文、日文、韓文、法文、德文、西班牙文等）\n- 估算每種語言在文本中的比例（按字符或單詞數量計算）\n- 按比例從高到低列出所有檢測到的語言\n- 要注意方言和地域特色\n- 如果文本為單一語言，該語言應為100%\n\n【語氣心情分析指南】\n- 分析整體的情感基調\n- 考慮語氣、詞彙選擇、標點符號等因素\n- 簡明扼要地描述心情狀態\n- 可以使用多個詞語組合來描述複雜的情緒\n\n【重要提示】\n- 只輸出上述格式的結果\n- 語言名稱要清楚明確\n- 百分比必須準確，總計為100%\n- 心情描述要簡潔但準確\n`;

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
    console.log(`[DEBUG] 檢測原始響應: ${responseText}`);

    let detectedLanguages: DetectedLanguage[] = [];
    let toneMood = "";

    const sections = responseText.split("[");
    for (const section of sections) {
      if (section.startsWith("語言]")) {
        let languageSection = section.replace("語言]", "").trim();
        if (languageSection.includes("[")) {
          languageSection = languageSection.split("[")[0].trim();
        }
        
        console.log(`[DEBUG] 語言部分: ${languageSection}`);
        
        // 解析每一行的語言和百分比
        const lines = languageSection.split("\n").filter(line => line.trim());
        for (const line of lines) {
          // 支持多種格式: "繁體中文: 80%", "繁體中文: 80", "繁體中文:80%"等
          const match = line.match(/^(.+?):\s*(\d+(?:\.\d+)?)\s*%?\s*$/);
          if (match) {
            const languageName = match[1].trim();
            const percentage = parseFloat(match[2]);
            console.log(`[DEBUG] 匹配到語言: ${languageName}, 百分比: ${percentage}`);
            detectedLanguages.push({
              language: languageName,
              percentage: percentage
            });
          } else {
            console.log(`[DEBUG] 行未匹配: ${line}`);
          }
        }
        
        // 確保按百分比從高到低排序
        detectedLanguages.sort((a, b) => b.percentage - a.percentage);
        console.log(`[DEBUG] 檢測到的語言總數: ${detectedLanguages.length}`);
      } else if (section.startsWith("語氣心情]")) {
        let value = section.replace("語氣心情]", "").trim();
        if (value.includes("[")) {
          value = value.split("[")[0].trim();
        }
        toneMood = value;
        console.log(`[DEBUG] 語氣心情: ${toneMood}`);
      }
    }

    return {
      detected_languages: detectedLanguages,
      tone_mood: toneMood
    };
  } catch (error) {
    console.log(`檢測錯誤: ${error}`);
    throw error;
  }
};
