import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { HEALTH_OPTIMIZATIONS } from "../../core/constants";

const lastValue = <T>(defaultValue: T) => ({
  reducer: (_left: T, right: T) => right,
  default: () => defaultValue
});

export const HealthState = Annotation.Root({
  status: Annotation<string>(lastValue("healthy")),
  service: Annotation<string>(lastValue("Bedrock Agent Core")),
  optimizations: Annotation<string[]>(lastValue([]))
});

export const createHealthGraph = () => {
  const healthNode = async () => {
    return {
      status: "healthy",
      service: "Bedrock Agent Core",
      optimizations: HEALTH_OPTIMIZATIONS
    };
  };

  return new StateGraph(HealthState)
    .addNode("health", healthNode)
    .addEdge(START, "health")
    .addEdge("health", END)
    .compile();
};
