import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { detectLanguageAndMood, DetectedLanguage } from "./detect";

const lastValue = <T>(defaultValue: T) => ({
  reducer: (_left: T, right: T) => right,
  default: () => defaultValue
});

export const DetectState = Annotation.Root({
  text: Annotation<string>(lastValue("")),
  model: Annotation<string>(lastValue("claude-3-haiku")),
  detectedLanguages: Annotation<DetectedLanguage[]>(lastValue([])),
  toneMood: Annotation<string>(lastValue(""))
});

const detectNode = async (state: any) => {
  const result = await detectLanguageAndMood(state.text, state.model);
  return {
    detectedLanguages: result.detected_languages,
    toneMood: result.tone_mood
  };
};

export const createDetectGraph = () => {
  return new StateGraph(DetectState)
    .addNode("detect", detectNode)
    .addEdge(START, "detect")
    .addEdge("detect", END)
    .compile();
};
