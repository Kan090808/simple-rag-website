from flask import Flask, render_template, request, jsonify, session
import boto3
from pathlib import Path
import os
import ssl

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB 圖片上限
app.config['PREFERRED_URL_SCHEME'] = 'http'  # 強制使用 HTTP
app.secret_key = 'bedrock-agent-core-secret'  # 用於 session

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')
s3_client = boto3.client('s3', region_name='ap-northeast-1')
bedrock_agent = boto3.client('bedrock-agent-runtime', region_name='ap-northeast-1')

# 固定配置
SYSTEM_PROMPT = """你是一個專業的客服助手，名字是阿萊Eli，在Letstalk工作。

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

# S3 RAG 配置
S3_RAG_SOURCES = [
    {
        "bucket": "bedrock.biatalk.cc",
        "keys": ["1113.txt", "1205.txt"]
    }
]

# 全域對話歷史存儲（簡單方案）
conversation_history = {}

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

def read_image_bytes(image_path):
    """讀取圖片的 bytes"""
    with open(image_path, 'rb') as img:
        return img.read()

def search_relevant_content(query, sources):
    """根據用戶查詢搜索相關的 RAG 內容
    
    Args:
        query: 用戶的問題
        sources: S3 RAG 源配置
        
    Returns:
        tuple: (relevant_context, rag_sources_with_matching_content)
        返回包含完整Q&A對的相關內容片段
    """
    try:
        # 標準化輸入為列表
        if isinstance(sources, dict):
            sources = [sources]
        elif not isinstance(sources, list):
            return "", []
        
        # 提取查詢的關鍵詞
        query_keywords = [word for word in query.lower().split() if len(word) > 1]
        
        rag_sources = []  # 只保存相關的片段
        relevant_sections = []  # 相關的內容片段
        
        for source in sources:
            bucket = source.get('bucket', '')
            if not bucket:
                continue
            
            keys = source.get('keys', [])
            if keys:
                for key in keys:
                    try:
                        file_response = s3_client.get_object(Bucket=bucket, Key=key)
                        full_content = file_response['Body'].read().decode('utf-8')
                        
                        # 搜索並提取相關段落（包含完整的Q&A）
                        excerpt = extract_relevant_sections(full_content, query_keywords)
                        
                        if excerpt:
                            rag_sources.append({
                                "file": key,
                                "bucket": bucket,
                                "content": excerpt
                            })
                            relevant_sections.append(f"【{key}】\n{excerpt}")
                        
                    except Exception as file_err:
                        print(f"獲取文件 {key} 錯誤: {file_err}")
            else:
                # 使用 prefix 列出文件
                prefix = source.get('prefix', '')
                response = s3_client.list_objects_v2(Bucket=bucket, Prefix=prefix, MaxKeys=10)
                
                for obj in response.get('Contents', []):
                    if obj['Key'].endswith(('.txt', '.md', '.json')):
                        try:
                            file_response = s3_client.get_object(Bucket=bucket, Key=obj['Key'])
                            full_content = file_response['Body'].read().decode('utf-8', errors='ignore')
                            
                            # 搜索並提取相關段落
                            excerpt = extract_relevant_sections(full_content, query_keywords)
                            
                            if excerpt:
                                rag_sources.append({
                                    "file": obj['Key'],
                                    "bucket": bucket,
                                    "content": excerpt
                                })
                                relevant_sections.append(f"【{obj['Key']}】\n{excerpt}")
                        except Exception as file_err:
                            print(f"獲取文件 {obj['Key']} 錯誤: {file_err}")
        
        # 構建上下文（只使用相關摘錄）
        context = "\n".join(relevant_sections) if relevant_sections else ""
        
        return context, rag_sources
    
    except Exception as e:
        print(f"RAG 搜索錯誤: {e}")
        return "", []

def extract_relevant_sections(content, keywords, max_length=5000):
    """從文件內容中提取包含關鍵詞的相關段落
    
    Args:
        content: 文件完整內容
        keywords: 關鍵詞列表
        max_length: 最大返回長度（5000 字符）
        
    Returns:
        提取的相關內容（確保包含完整的Q&A對）
    """
    if not keywords:
        return ""
    
    lines = content.split('\n')
    
    # 找到所有匹配的行索引
    matched_indices = []
    for i, line in enumerate(lines):
        line_lower = line.lower()
        if any(keyword in line_lower for keyword in keywords):
            matched_indices.append(i)
    
    if not matched_indices:
        return ""
    
    # 為每個匹配點提取前後上下文，形成完整的Q&A段落
    result_sections = []
    
    for match_idx in matched_indices:
        # 尋找段落的開始（標題或問題）
        section_start = max(0, match_idx - 10)  # 往前看最多 10 行
        
        # 尋找段落的結束（下一個標題或足夠的內容）
        section_end = min(len(lines), match_idx + 50)  # 往後看最多 50 行
        
        # 提取段落
        section_lines = lines[section_start:section_end]
        section_text = '\n'.join(section_lines).strip()
        
        # 添加到結果（避免重複）
        if section_text and section_text not in result_sections:
            result_sections.append(section_text)
    
    # 合併所有相關段落，但限制總長度
    merged_result = '\n\n---\n\n'.join(result_sections)
    
    # 如果超過最大長度，截斷但保留關鍵信息
    if len(merged_result) > max_length:
        merged_result = merged_result[:max_length]
        # 確保最後一行完整
        last_newline = merged_result.rfind('\n')
        if last_newline > 0:
            merged_result = merged_result[:last_newline] + '\n...'
    
    return merged_result

def get_rag_context_from_s3(sources):
    """從 S3 取得多個文件的 RAG 內容，返回內容和來源信息
    
    Returns:
        tuple: (context_string, source_info_list)
        source_info_list 中每個元素包含: {"file": 文件名, "bucket": bucket, "content": 文件內容}
    """
    try:
        # 標準化輸入為列表
        if isinstance(sources, dict):
            sources = [sources]
        elif not isinstance(sources, list):
            return "", []
        
        context = ""
        rag_sources = []  # 記錄 RAG 來源
        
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
                        full_content = file_response['Body'].read().decode('utf-8')
                        # 用於系統提示的截斷版本
                        truncated_content = full_content[:2000]
                        context += f"\n## 文件: {key}\n{truncated_content}\n"
                        # 記錄完整內容供前端顯示
                        rag_sources.append({
                            "file": key,
                            "bucket": bucket,
                            "content": full_content  # 完整內容
                        })
                    except Exception as file_err:
                        print(f"獲取文件 {key} 錯誤: {file_err}")
            else:
                # 使用 prefix 列出文件
                prefix = source.get('prefix', '')
                response = s3_client.list_objects_v2(Bucket=bucket, Prefix=prefix, MaxKeys=10)
                
                for obj in response.get('Contents', []):
                    if obj['Key'].endswith(('.txt', '.md', '.json')):
                        file_response = s3_client.get_object(Bucket=bucket, Key=obj['Key'])
                        # 讀取完整內容
                        full_content = file_response['Body'].read().decode('utf-8', errors='ignore')
                        # 用於系統提示的截斷版本
                        truncated_content = full_content[:2000] if len(full_content) > 2000 else full_content
                        context += f"\n【{obj['Key']}】\n{truncated_content}\n"
                        # 記錄完整內容供前端顯示
                        rag_sources.append({
                            "file": obj['Key'],
                            "bucket": bucket,
                            "content": full_content  # 完整內容
                        })
        
        return context, rag_sources
    except Exception as e:
        print(f"S3 RAG 錯誤: {e}")
        return "", []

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

def chat(session_id, message, image_bytes=None, image_format=None, history=None):
    """發送文字或圖片+文字到 Claude，自動使用固定的 system prompt 和基於查詢的 RAG"""
    if history is None:
        history = []
    
    # 構建當前訊息內容
    content = []
    
    # 如果有圖片，先添加圖片
    if image_bytes and image_format:
        content.append({
            "image": {
                "format": image_format,
                "source": {
                    "bytes": image_bytes
                }
            }
        })
    
    # 添加文字
    content.append({"text": message})
    
    # 構建完整訊息列表（歷史 + 新訊息）
    messages = history + [{"role": "user", "content": content}]
    
    # 根據用戶查詢搜索相關的 RAG 內容
    rag_context, rag_sources = search_relevant_content(message, S3_RAG_SOURCES)
    
    # 構建系統提示 - 將 RAG 內容添加到系統提示中
    system = [{"text": SYSTEM_PROMPT}]
    
    if rag_context and rag_context.strip():
        rag_text = f"\n\n【知識庫】\n以下是你必須參考的唯一信息來源，所有回答都必須基於這些內容：\n{rag_context}"
        system[0]["text"] += rag_text
    
    response = client.converse(
        modelId='anthropic.claude-3-haiku-20240307-v1:0',
        messages=messages,
        system=system,
        inferenceConfig={
            "maxTokens": 2048,
            "temperature": 0.1  # 降低隨機性，提高一致性
        }
    )
    
    ai_response = response['output']['message']['content'][0]['text']
    
    # 保存到歷史
    new_history = messages + [{"role": "assistant", "content": [{"text": ai_response}]}]
    conversation_history[session_id] = new_history
    
    return ai_response, new_history, rag_sources

@app.route('/')
def index():
    """主頁"""
    return render_template('index.html')

@app.route('/api/chat', methods=['POST'])
def api_chat():
    """API 端點：接收文字和圖片，回傳 AI 回應"""
    try:
        # 獲取或創建 session ID
        session_id = request.form.get('session_id', request.remote_addr)
        message = request.form.get('message', '').strip()
        
        if not message:
            return jsonify({'error': '訊息不能為空'}), 400
        
        image_bytes = None
        image_format = None
        
        # 檢查是否有上傳圖片
        if 'image' in request.files:
            file = request.files['image']
            if file and file.filename and file.filename != '':
                try:
                    # 讀取圖片 bytes
                    image_bytes = file.read()
                    # 根據檔名判斷格式
                    ext = Path(file.filename).suffix.lower()
                    formats = {
                        '.jpg': 'jpeg',
                        '.jpeg': 'jpeg',
                        '.png': 'png',
                        '.gif': 'gif',
                        '.webp': 'webp'
                    }
                    image_format = formats.get(ext, 'jpeg')
                    print(f"[{session_id}] 圖片已上傳: {file.filename}, 格式: {image_format}, 大小: {len(image_bytes)} bytes")
                except Exception as e:
                    print(f"[{session_id}] 圖片處理錯誤: {e}")
        
        # 獲取對話歷史
        history = conversation_history.get(session_id, [])
        
        # 調用 chat 函數（自動使用固定的 system prompt 和 RAG）
        ai_response, updated_history, rag_sources = chat(session_id, message, image_bytes, image_format, history)
        
        return jsonify({
            'success': True,
            'session_id': session_id,
            'message': message,
            'response': ai_response,
            'has_image': image_bytes is not None,
            'rag_sources': rag_sources,  # 返回 RAG 來源信息
            'history_length': len(updated_history)
        })
    
    except Exception as e:
        print(f"API 錯誤: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/clear', methods=['POST'])
def clear_history():
    """清除對話歷史"""
    try:
        session_id = request.json.get('session_id', request.remote_addr)
        if session_id in conversation_history:
            del conversation_history[session_id]
        print(f"[{session_id}] 對話歷史已清除")
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/health', methods=['GET'])
def health():
    """健康檢查"""
    return jsonify({'status': 'healthy', 'service': 'Bedrock Agent Core'})

if __name__ == '__main__':
    # Run plain HTTP server
    app.run(debug=True, host='0.0.0.0', port=5001)
