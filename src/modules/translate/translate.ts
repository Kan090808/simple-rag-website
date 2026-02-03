import fs from "fs";
import path from "path";
import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { bedrockRuntimeClient } from "../../core/aws";

const TERMINOLOGY_FILE = "terminology_mapping.json";

export class TerminologyMapper {
  private filePath: string;
  public mapping: Record<string, string>;

  constructor(filePath = TERMINOLOGY_FILE) {
    this.filePath = filePath;
    this.mapping = this.loadMapping();
  }

  private loadMapping(): Record<string, string> {
    const resolvedPath = path.resolve(__dirname, this.filePath);
    if (!fs.existsSync(resolvedPath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(resolvedPath, "utf8");
      return JSON.parse(raw);
    } catch (error) {
      console.log(`加載對照表失敗: ${error}`);
      return {};
    }
  }

  private saveMapping(): void {
    const resolvedPath = path.resolve(process.cwd(), this.filePath);
    try {
      fs.writeFileSync(resolvedPath, JSON.stringify(this.mapping, null, 2), "utf8");
    } catch (error) {
      console.log(`保存對照表失敗: ${error}`);
    }
  }

  addTerm(original: string, translated: string): void {
    this.mapping[original.trim()] = translated.trim();
    this.saveMapping();
    console.log(`已新增: ${original} -> ${translated}`);
  }

  getTerm(original: string): string | undefined {
    return this.mapping[original.trim()];
  }

  getContextString(): string {
    const entries = Object.entries(this.mapping);
    if (!entries.length) {
      return "";
    }
    let mappingText = "已知的專有名詞對照表:\n";
    for (const [original, translated] of entries) {
      mappingText += `- ${original} -> ${translated}\n`;
    }
    return mappingText;
  }

  extractAndUpdateTerms(_sourceText: string, _translatedText: string): void {
    return;
  }

  getAllMappings(): Record<string, string> {
    return { ...this.mapping };
  }

  overwriteMappings(nextMapping: Record<string, string>): void {
    this.mapping = { ...nextMapping };
    this.saveMapping();
  }
}

export const terminologyMapper = new TerminologyMapper();

export const translate = async (
  text: string,
  sourceLanguage = "auto",
  targetLanguage = "zh-TW",
  customInstructions: string | null = null,
  model = "claude-3-haiku"
): Promise<string> => {
  const modelMap: Record<string, string> = {
    "claude-3-haiku": "anthropic.claude-3-haiku-20240307-v1:0",
    "nova-lite": "amazon.nova-lite-v1:0"
  };
  const modelId = modelMap[model] || "anthropic.claude-3-haiku-20240307-v1:0";

  const languageNames: Record<string, string> = {
    auto: "原文語言",
    English: "英文",
    "zh-TW": "繁體中文",
    "繁體中文": "繁體中文",
    "zh-CN": "簡體中文",
    "簡體中文": "簡體中文",
    中文: "繁體中文",
    日文: "日文",
    Japanese: "日文",
    韓文: "韓文",
    Korean: "韓文",
    法文: "法文",
    French: "法文",
    德文: "德文",
    German: "德文",
    西班牙文: "西班牙文",
    Spanish: "西班牙文"
  };

  const sourceLangDisplay = languageNames[sourceLanguage] || sourceLanguage;
  const targetLangDisplay = languageNames[targetLanguage] || targetLanguage;
  const terminologyContext = terminologyMapper.getContextString();

  const systemPrompt = `你是一個專業的翻譯專家，精通多種語言。\n\n任務: 將用戶提供的文本從${sourceLangDisplay}翻譯為${targetLangDisplay}。\n\n重要規則:\n- 你的回答必須100%使用${targetLangDisplay}，只回答翻譯後的文本\n- 不要添加任何解釋、評論、或額外說明\n- 只輸出翻譯結果，不要有任何其他內容\n\n翻譯標準:\n1. 翻譯必須準確、自然、符合${targetLangDisplay}的表達習慣\n2. 保留原文的語氣和風格\n3. 對數字、日期、URL 等內容保持不變\n4. 適當處理文化差異和習語\n\n專有名詞處理:\n${terminologyContext || "尚無已知專有名詞對照表。"}\n\n重要提示:\n- 如果專有名詞對照表中有提到的術語，必須使用對照表中的翻譯\n- 如果遇到新的專有名詞，請使用業界標準翻譯或音譯\n\n${customInstructions ? `自定義指示: ${customInstructions}` : ""}\n\n最後提醒: 只輸出翻譯後的文本，不要輸出原文或任何其他內容。`;

  try {
    const response = await bedrockRuntimeClient.send(
      new ConverseCommand({
        modelId,
        messages: [
          {
            role: "user",
            content: [{ text: `請翻譯以下內容：\n\n${text}` }]
          }
        ],
        system: [{ text: systemPrompt }],
        inferenceConfig: {
          maxTokens: 2048,
          temperature: 0.1
        }
      })
    );

    const translatedText = response.output?.message?.content?.[0]?.text || "";
    return translatedText;
  } catch (error) {
    console.log(`翻譯錯誤: ${error}`);
    throw error;
  }
};

export const updateTerminology = (original: string, translated: string): void => {
  terminologyMapper.addTerm(original, translated);
};

export const getTerminologyMappings = (): Record<string, string> => {
  return terminologyMapper.getAllMappings();
};
