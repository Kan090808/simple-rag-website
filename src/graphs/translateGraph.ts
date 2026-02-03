import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { translate, terminologyMapper } from "../translate";

const lastValue = <T>(defaultValue: T) => ({
  reducer: (_left: T, right: T) => right,
  default: () => defaultValue
});

export const TranslateState = Annotation.Root({
  text: Annotation<string>(lastValue("")),
  sourceLanguage: Annotation<string>(lastValue("auto")),
  targetLanguage: Annotation<string>(lastValue("zh-TW")),
  model: Annotation<string>(lastValue("claude-3-haiku")),
  translatedText: Annotation<string>(lastValue("")),
  terminologyCount: Annotation<number>(lastValue(0))
});

const translateNode = async (state: any) => {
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

export const createTranslateGraph = () => {
  return new StateGraph(TranslateState)
    .addNode("translate", translateNode)
    .addEdge(START, "translate")
    .addEdge("translate", END)
    .compile();
};
