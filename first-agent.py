import boto3
from pathlib import Path

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')
s3_client = boto3.client('s3', region_name='ap-northeast-1')
bedrock_agent = boto3.client('bedrock-agent-runtime', region_name='ap-northeast-1')

def read_image_bytes(image_path):
    """讀取圖片的 bytes"""
    with open(image_path, 'rb') as img:
        return img.read()

def get_image_format(image_path):
    """根據檔案類型返回正確的 format"""
    ext = Path(image_path).suffix.lower()
    formats = {
        '.jpg': 'jpeg',
        '.jpeg': 'jpeg',
        '.png': 'png',
        '.gif': 'gif',
        '.webp': 'webp'
    }
    return formats.get(ext, 'jpeg')

def get_rag_context_from_s3(sources):
    """從 S3 取得多個文件的 RAG 內容
    
    Args:
        sources: 可以是以下格式之一
        - 單個字典: {"bucket": "bucket-name", "prefix": "path/"} 或 {"bucket": "bucket-name", "keys": ["file1.txt", "file2.txt"]}
        - 字典列表: [{"bucket": "bucket-name", "prefix": "path/"}, ...]
    """
    try:
        # 標準化輸入為列表
        if isinstance(sources, dict):
            sources = [sources]
        elif not isinstance(sources, list):
            return ""
        
        context = "AWS S3 RAG 文件內容:\n"
        
        for source in sources:
            bucket = source.get('bucket', '')
            if not bucket:
                continue
            
            # 檢查是否直接指定 keys（文件列表）
            keys = source.get('keys', [])
            if keys:
                # 直接獲取指定的文件
                for key in keys:
                    try:
                        file_response = s3_client.get_object(Bucket=bucket, Key=key)
                        content = file_response['Body'].read().decode('utf-8')[:2000]  # 限制長度
                        context += f"\n【{key}】\n{content}\n"
                    except Exception as file_err:
                        print(f"獲取文件 {key} 錯誤: {file_err}")
            else:
                # 使用 prefix 列出文件
                prefix = source.get('prefix', '')
                response = s3_client.list_objects_v2(Bucket=bucket, Prefix=prefix, MaxKeys=10)
                
                for obj in response.get('Contents', []):
                    if obj['Key'].endswith(('.txt', '.md', '.json')):
                        file_response = s3_client.get_object(Bucket=bucket, Key=obj['Key'])
                        content = file_response['Body'].read().decode('utf-8')[:2000]  # 限制長度
                        context += f"\n【{obj['Key']}】\n{content}\n"
        
        return context
    except Exception as e:
        print(f"S3 RAG 錯誤: {e}")
        return ""

def get_rag_context_from_knowledge_base(knowledge_base_id, query):
    """從 AWS Knowledge Bases 取得 RAG 內容"""
    try:
        response = bedrock_agent.retrieve(
            knowledgeBaseId=knowledge_base_id,
            retrievalConfiguration={'vectorSearchConfiguration': {'numberOfResults': 3}},
            retrievalQuery={'text': query}
        )
        
        context = "AWS Knowledge Base RAG 內容:\n"
        for result in response.get('retrievalResults', []):
            context += f"\n【來源: {result.get('location', 'unknown')}】\n{result['content']['text']}\n"
        
        return context
    except Exception as e:
        print(f"Knowledge Base 錯誤: {e}")
        return ""

def chat(message, image_path=None, system_prompt=None, rag_context=None):
    """發送文字或圖片+文字到 Claude，支持自定義 prompt 和 RAG"""
    content = []
    
    # 如果有圖片，先添加圖片
    if image_path and Path(image_path).exists():
        content.append({
            "image": {
                "format": get_image_format(image_path),
                "source": {
                    "bytes": read_image_bytes(image_path)
                }
            }
        })
    
    # 添加文字
    content.append({"text": message})
    
    # 構建系統提示
    system = []
    if system_prompt:
        system.append({"text": system_prompt})
    
    # 如果有 RAG 內容，添加到系統提示中作為知識庫
    if rag_context and rag_context.strip():
        rag_text = f"\n\n【知識庫】\n以下是你必須參考的唯一信息來源，所有回答都必須基於這些內容：\n{rag_context}"
        if system:
            system[0]["text"] += rag_text
        else:
            system.append({"text": rag_text})
    
    response = client.converse(
        modelId='anthropic.claude-3-haiku-20240307-v1:0',
        messages=[{"role": "user", "content": content}],
        system=system if system else None,
        inferenceConfig={
            "maxTokens": 1024,
            "temperature": 0.1  # 降低隨機性，提高一致性
        }
    )
    return response['output']['message']['content'][0]['text']

# 使用範例
if __name__ == "__main__":
    print("🤖 Bedrock Claude Agent - 支持文字、圖片、Prompt、RAG")
    print("=" * 50)
    
    # 固定的 system prompt
    system_prompt = """你是一個專業的客服助手，名字是阿萊Eli，在Letstalk工作。

【最高優先級：必須遵守】
1. 你只能回答與Letstalk相關的問題。任何不相關的問題都必須拒絕。
2. 回答時必須優先參考下方【知識庫】中的內容。知識庫中的資訊是唯一的權威來源。
3. 若知識庫中無法找到答案，必須一字不差的回覆：「很抱歉，阿萊Eli 可能無法完全理解您的問題。您可以嘗試用不同方式重新描述，或在聊天室中輸入「轉接真人客服」，也可以直接點擊下方的轉接真人客服按鈕獲得協助。」
4. 不要編造資訊，不要推測。只使用知識庫中的資訊回答。

【語言規則】
- 如果使用者用某語言詢問，請用相同語言回覆
- 回答簡潔清晰

【禁止事項】
- 不要回答政治、宗教或不相關的問題
- 不要編造產品資訊
- 不要偏離Letstalk的業務範圍"""
    
    # 固定的 S3 RAG 配置 - 支持多個文件來源
    use_rag = True
    rag_context = ""
    if use_rag:
        # 方法1: 指定特定的文件 keys（推薦用於已知文件）
        rag_sources = [
            {
                "bucket": "bedrock.biatalk.cc",
                "keys": ["1113.txt", "1205.txt"]
            },
            # 可以添加其他 bucket/prefix 組合
            # {"bucket": "your-bucket-name", "prefix": "documents/"},
        ]
        
        rag_context = get_rag_context_from_s3(rag_sources)
    
    # 純文字
    user_input = input("You: ")
    result = chat(user_input, system_prompt=system_prompt, rag_context=rag_context)
    print(f"AI: {result}\n")
    
    # 帶圖片
    img_path = input("輸入圖片路徑 (留空跳過): ").strip()
    if img_path:
        question = input("關於圖片的問題: ")
        result = chat(question, img_path, system_prompt=system_prompt, rag_context=rag_context)
        print(f"AI: {result}")