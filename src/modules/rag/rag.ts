import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { RetrieveCommand } from "@aws-sdk/client-bedrock-agent-runtime";
import { CachedS3Content } from "../../core/cache";
import { RAG_CONCURRENCY, RAG_EXCERPT_MAX_LENGTH, RAG_MAX_CONTEXT_LENGTH } from "../../core/constants";
import { bedrockAgentClient, s3Client } from "../../core/aws";

export interface S3RagSource {
  bucket: string;
  keys?: string[];
  prefix?: string;
}

export interface RagSourceWithContent {
  file: string;
  bucket: string;
  content: string;
}

const normalizeSources = (sources: S3RagSource | S3RagSource[] | unknown): S3RagSource[] => {
  if (!sources) {
    return [];
  }
  if (Array.isArray(sources)) {
    return sources;
  }
  if (typeof sources === "object") {
    return [sources as S3RagSource];
  }
  return [];
};

const streamToString = async (stream: any): Promise<string> => {
  if (!stream) {
    return "";
  }
  if (typeof stream === "string") {
    return stream;
  }
  if (stream instanceof Uint8Array) {
    return Buffer.from(stream).toString("utf-8");
  }
  if (typeof stream.transformToByteArray === "function") {
    const bytes = await stream.transformToByteArray();
    return Buffer.from(bytes).toString("utf-8");
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf-8");
};

export const extractRelevantSections = (
  content: string,
  keywords: string[],
  maxLength = RAG_EXCERPT_MAX_LENGTH
): string => {
  if (!keywords.length) {
    return "";
  }

  const lines = content.split("\n");
  const matchedIndices: number[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const lineLower = lines[i].toLowerCase();
    if (keywords.some((keyword) => lineLower.includes(keyword))) {
      matchedIndices.push(i);
    }
  }

  if (!matchedIndices.length) {
    return "";
  }

  const resultSections: string[] = [];
  for (const matchIndex of matchedIndices) {
    const sectionStart = Math.max(0, matchIndex - 5);
    const sectionEnd = Math.min(lines.length, matchIndex + 30);
    const sectionLines = lines.slice(sectionStart, sectionEnd);
    const sectionText = sectionLines.join("\n").trim();
    if (sectionText && !resultSections.includes(sectionText)) {
      resultSections.push(sectionText);
    }
  }

  let mergedResult = resultSections.join("\n\n---\n\n");
  if (mergedResult.length > maxLength) {
    mergedResult = mergedResult.slice(0, maxLength);
    const lastNewline = mergedResult.lastIndexOf("\n");
    if (lastNewline > 0) {
      mergedResult = `${mergedResult.slice(0, lastNewline)}\n...`;
    }
  }

  return mergedResult;
};

const truncateContext = (text: string, maxLength: number): string => {
  if (text.length <= maxLength) {
    return text;
  }
  const slice = text.slice(0, maxLength);
  const lastNewline = slice.lastIndexOf("\n");
  if (lastNewline > 0) {
    return `${slice.slice(0, lastNewline)}\n...`;
  }
  return `${slice}\n...`;
};

const runWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  handler: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let index = 0;

  const workers = Array.from({ length: Math.max(1, limit) }).map(async () => {
    while (index < items.length) {
      const currentIndex = index;
      const current = items[currentIndex];
      index += 1;
      results[currentIndex] = await handler(current);
    }
  });

  await Promise.all(workers);
  return results;
};

export const searchRelevantContent = async (
  query: string,
  sources: S3RagSource | S3RagSource[] | unknown,
  cache: CachedS3Content
): Promise<{ context: string; ragSources: RagSourceWithContent[] }> => {
  try {
    const normalizedSources = normalizeSources(sources);
    if (!normalizedSources.length) {
      return { context: "", ragSources: [] };
    }

    const queryKeywords = query
      .toLowerCase()
      .split(/\s+/)
      .map((word) => word.trim())
      .filter((word) => word.length > 1);

    const ragSources: RagSourceWithContent[] = [];
    const relevantSections: string[] = [];
    const tasks: Array<{ bucket: string; key: string }> = [];

    for (const source of normalizedSources) {
      const bucket = source.bucket || "";
      if (!bucket) {
        continue;
      }

      const keys = source.keys || [];
      for (const key of keys) {
        tasks.push({ bucket, key });
      }
    }

    if (!tasks.length) {
      return { context: "", ragSources: [] };
    }

    const results = await runWithConcurrency(tasks, RAG_CONCURRENCY, async ({ bucket, key }) => {
      try {
        const cachedContent = cache.get(bucket, key);
        let fullContent = "";
        if (cachedContent) {
          fullContent = cachedContent;
          console.log(`[快取命中] ${key}`);
        } else {
          const response = await s3Client.send(
            new GetObjectCommand({
              Bucket: bucket,
              Key: key
            })
          );
          fullContent = await streamToString(response.Body);
          cache.set(bucket, key, fullContent);
        }

        const excerpt = extractRelevantSections(fullContent, queryKeywords);
        if (excerpt) {
          return { file: key, bucket, excerpt };
        }
      } catch (error) {
        console.log(`獲取文件 ${key} 錯誤: ${error}`);
      }
      return null;
    });

    for (const result of results) {
      if (!result) {
        continue;
      }
      ragSources.push({
        file: result.file,
        bucket: result.bucket,
        content: result.excerpt
      });
      relevantSections.push(`【${result.file}】\n${result.excerpt}`);
    }

    const context = relevantSections.length
      ? truncateContext(relevantSections.join("\n"), RAG_MAX_CONTEXT_LENGTH)
      : "";
    return { context, ragSources };
  } catch (error) {
    console.log(`RAG 搜索錯誤: ${error}`);
    return { context: "", ragSources: [] };
  }
};

export const getRagContextFromS3 = async (
  sources: S3RagSource | S3RagSource[] | unknown
): Promise<{ context: string; ragSources: RagSourceWithContent[] }> => {
  try {
    const normalizedSources = normalizeSources(sources);
    if (!normalizedSources.length) {
      return { context: "", ragSources: [] };
    }

    let context = "";
    const ragSources: RagSourceWithContent[] = [];
    const tasks: Array<{ bucket: string; key: string }> = [];

    for (const source of normalizedSources) {
      const bucket = source.bucket || "";
      if (!bucket) {
        continue;
      }

      const keys = source.keys || [];
      if (keys.length) {
        for (const key of keys) {
          tasks.push({ bucket, key });
        }
      } else {
        const prefix = source.prefix || "";
        const response = await s3Client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            MaxKeys: 10
          })
        );

        const contents = response.Contents || [];
        for (const obj of contents) {
          const key = obj.Key || "";
          if (!key || !key.match(/\.(txt|md|json)$/i)) {
            continue;
          }
          tasks.push({ bucket, key });
        }
      }
    }

    const results = await runWithConcurrency(tasks, RAG_CONCURRENCY, async ({ bucket, key }) => {
      try {
        const response = await s3Client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: key
          })
        );
        const fullContent = await streamToString(response.Body);
        const truncatedContent = fullContent.slice(0, RAG_EXCERPT_MAX_LENGTH);
        return { bucket, key, fullContent, truncatedContent };
      } catch (error) {
        console.log(`獲取文件 ${key} 錯誤: ${error}`);
      }
      return null;
    });

    for (const result of results) {
      if (!result) {
        continue;
      }
      context += `\n【${result.key}】\n${result.truncatedContent}\n`;
      ragSources.push({
        file: result.key,
        bucket: result.bucket,
        content: result.fullContent
      });
    }

    return { context: truncateContext(context, RAG_MAX_CONTEXT_LENGTH), ragSources };
  } catch (error) {
    console.log(`S3 RAG 錯誤: ${error}`);
    return { context: "", ragSources: [] };
  }
};

export const getRagContextFromKnowledgeBase = async (
  knowledgeBaseId: string,
  query: string
): Promise<string> => {
  try {
    const response = await bedrockAgentClient.send(
      new RetrieveCommand({
        knowledgeBaseId,
        retrievalConfiguration: {
          vectorSearchConfiguration: {
            numberOfResults: 3
          }
        },
        retrievalQuery: { text: query }
      })
    );

    let context = "AWS Knowledge Base RAG 內容:\n";
    const results = (response as any).retrievalResults || [];
    for (const result of results) {
      const location = result.location || "unknown";
      const text = result.content?.text || "";
      context += `\n【來源: ${location}】\n${text}\n`;
    }

    return context;
  } catch (error) {
    console.log(`Knowledge Base 錯誤: ${error}`);
    return "";
  }
};
