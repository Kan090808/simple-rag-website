import { StateGraph, Annotation, START, END } from "@langchain/langgraph";
import { terminologyMapper } from "../translate";

const lastValue = <T>(defaultValue: T) => ({
  reducer: (_left: T, right: T) => right,
  default: () => defaultValue
});

export const TerminologyState = Annotation.Root({
  action: Annotation<"get" | "add" | "delete">(lastValue("get")),
  original: Annotation<string>(lastValue("")),
  translated: Annotation<string>(lastValue("")),
  mappings: Annotation<Record<string, string>>(lastValue({})),
  message: Annotation<string>(lastValue("")),
  success: Annotation<boolean>(lastValue(true))
});

const terminologyNode = async (state: any) => {
  if (state.action === "get") {
    const mappings = terminologyMapper.getAllMappings();
    return { mappings, success: true };
  }

  if (state.action === "add") {
    if (!state.original || !state.translated) {
      throw new Error("原文和翻譯不能為空");
    }
    terminologyMapper.addTerm(state.original, state.translated);
    return {
      success: true,
      message: `已新增: ${state.original} -> ${state.translated}`,
      mappings: terminologyMapper.getAllMappings()
    };
  }

  if (!state.original) {
    throw new Error("專有名詞不能為空");
  }

  const mappings = terminologyMapper.getAllMappings();
  if (!Object.prototype.hasOwnProperty.call(mappings, state.original)) {
    const error = new Error("專有名詞不存在");
    (error as any).statusCode = 404;
    throw error;
  }

  delete mappings[state.original];
  terminologyMapper.overwriteMappings(mappings);

  return {
    success: true,
    message: `已刪除: ${state.original}`,
    mappings: terminologyMapper.getAllMappings()
  };
};

export const createTerminologyGraph = () => {
  return new StateGraph(TerminologyState)
    .addNode("terminology", terminologyNode)
    .addEdge(START, "terminology")
    .addEdge("terminology", END)
    .compile();
};
