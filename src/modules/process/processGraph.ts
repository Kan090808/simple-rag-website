import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { translate, terminologyMapper } from "../translate/translate";
import { detectLanguageAndMood, DetectedLanguage } from "../detect/detect";

const lastValue = <T>(defaultValue: T) => ({
  reducer: (_left: T, right: T) => right,
  default: () => defaultValue
});

export const ProcessState = Annotation.Root({
  // 输入参数
  text: Annotation<string>(lastValue("")),
  model: Annotation<string>(lastValue("claude-3-haiku")),
  
  // 翻译相关
  sourceLanguage: Annotation<string>(lastValue("auto")),
  targetLanguage: Annotation<string>(lastValue("zh-TW")),
  needTranslate: Annotation<boolean>(lastValue(false)),
  translatedText: Annotation<string>(lastValue("")),
  terminologyCount: Annotation<number>(lastValue(0)),
  
  // 检测相关
  needDetect: Annotation<boolean>(lastValue(false)),
  detectedLanguages: Annotation<DetectedLanguage[]>(lastValue([])),
  toneMood: Annotation<string>(lastValue(""))
});

// 翻译 node
const translateNode = async (state: any) => {
  if (!state.needTranslate) {
    return {
      translatedText: "",
      terminologyCount: 0
    };
  }

  console.log(`[翻譯] 開始翻譯: ${state.sourceLanguage} -> ${state.targetLanguage}`);
  const translatedText = await translate(
    state.text,
    state.sourceLanguage,
    state.targetLanguage,
    null,
    state.model
  );

  return {
    translatedText,
    terminologyCount: Object.keys(terminologyMapper.getAllMappings()).length
  };
};

// 检测 node
const detectNode = async (state: any) => {
  if (!state.needDetect) {
    return {
      detectedLanguages: [],
      toneMood: ""
    };
  }

  console.log(`[檢測] 開始檢測語言和語氣`);
  const result = await detectLanguageAndMood(state.text, state.model);
  return {
    detectedLanguages: result.detected_languages,
    toneMood: result.tone_mood
  };
};

export const createProcessGraph = () => {
  const graph = new StateGraph(ProcessState)
    .addNode("translate", translateNode)
    .addNode("detect", detectNode);

  // 条件边：根据需要执行翻译
  graph.addConditionalEdges(
    START,
    (state: any) => {
      // 如果需要翻译或检测，路由到对应节点，否则结束
      if (state.needTranslate && state.needDetect) {
        return "both"; // 同时需要
      } else if (state.needTranslate) {
        return "translate";
      } else if (state.needDetect) {
        return "detect";
      } else {
        return "end";
      }
    },
    {
      both: "translate", // 先执行翻译
      translate: "translate",
      detect: "detect",
      end: END
    }
  );

  // 翻译后的路由
  graph.addConditionalEdges(
    "translate",
    (state: any) => {
      if (state.needDetect) {
        return "detect";
      }
      return END;
    },
    {
      detect: "detect",
      [END]: END
    }
  );

  // 检测后结束
  graph.addEdge("detect", END);

  return graph.compile();
};
