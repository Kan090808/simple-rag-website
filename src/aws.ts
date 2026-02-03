import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { BedrockAgentRuntimeClient } from "@aws-sdk/client-bedrock-agent-runtime";
import { S3Client } from "@aws-sdk/client-s3";

const region = process.env.AWS_REGION || "ap-northeast-1";

export const bedrockRuntimeClient = new BedrockRuntimeClient({ region });
export const bedrockAgentClient = new BedrockAgentRuntimeClient({ region });
export const s3Client = new S3Client({ region });
