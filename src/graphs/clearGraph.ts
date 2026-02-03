import { StateGraph, Annotation, START, END } from "@langchain/langgraph";

const lastValue = <T>(defaultValue: T) => ({
  reducer: (_left: T, right: T) => right,
  default: () => defaultValue
});

export const ClearState = Annotation.Root({
  sessionId: Annotation<string>(lastValue("")),
  success: Annotation<boolean>(lastValue(true))
});

export const createClearGraph = (conversationHistory: Map<string, { messages: any[]; updatedAt: number }>) => {
  const clearNode = async (state: any) => {
    if (conversationHistory.has(state.sessionId)) {
      conversationHistory.delete(state.sessionId);
    }
    return { success: true };
  };

  return new StateGraph(ClearState)
    .addNode("clear", clearNode)
    .addEdge(START, "clear")
    .addEdge("clear", END)
    .compile();
};
