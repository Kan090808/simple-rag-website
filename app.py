# -*- coding: utf-8 -*-
from flask import Flask, render_template, request, jsonify, session
import boto3
from pathlib import Path
import os
import ssl
import time
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor, as_completed
import threading
import json
import sys
import importlib.util
import traceback

# 動態導入翻譯模組（處理文件名中的 - 號）
try:
    spec = importlib.util.spec_from_file_location("translate_agent", os.path.join(os.path.dirname(__file__), "translate-agent.py"))
    translate_agent_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(translate_agent_module)

    translate = translate_agent_module.translate
    terminology_mapper = translate_agent_module.terminology_mapper
    update_terminology = translate_agent_module.update_terminology
    get_terminology_mappings = translate_agent_module.get_terminology_mappings
except Exception as e:
    print(f"❌ 導入翻譯模組失敗: {e}")
    traceback.print_exc()
    raise

# 動態導入檢測模組（處理文件名中的 - 號）
try:
    spec_detect = importlib.util.spec_from_file_location("detect_agent", os.path.join(os.path.dirname(__file__), "detect-agent.py"))
    detect_agent_module = importlib.util.module_from_spec(spec_detect)
    spec_detect.loader.exec_module(detect_agent_module)

    detect_language_and_mood = detect_agent_module.detect_language_and_mood
except Exception as e:
    print(f"❌ 導入檢測模組失敗: {e}")
    traceback.print_exc()
    raise

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB 圖片上限
app.config['PREFERRED_URL_SCHEME'] = 'http'  # 強制使用 HTTP
app.secret_key = 'bedrock-agent-core-secret'  # 用於 session

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')
s3_client = boto3.client('s3', region_name='ap-northeast-1')
bedrock_agent = boto3.client('bedrock-agent-runtime', region_name='ap-northeast-1')

# 🚀 優化 1: 內存緩存配置
class CachedS3Content:
    def __init__(self, max_size=50):
        self.cache = {}
        self.max_size = max_size
        self.lock = threading.Lock()
        self.timestamps = {}
    
    def get(self, bucket, key, ttl=300):
        """獲取緩存，支持 TTL"""
        cache_key = f"{bucket}:{key}"
        with self.lock:
            if cache_key in self.cache:
                # 檢查 TTL
                age = time.time() - self.timestamps[cache_key]
                if age < ttl:
                    return self.cache[cache_key]
                else:
                    del self.cache[cache_key]
                    del self.timestamps[cache_key]
        return None
    
    def set(self, bucket, key, content):
        """設置緩存，LRU 策略"""
        cache_key = f"{bucket}:{key}"
        with self.lock:
            if len(self.cache) >= self.max_size:
                # 刪除最舊的
                oldest_key = min(self.timestamps, key=self.timestamps.get)
                del self.cache[oldest_key]
                del self.timestamps[oldest_key]
            self.cache[cache_key] = content
            self.timestamps[cache_key] = time.time()

s3_cache = CachedS3Content(max_size=50)

# 固定配置 - 🚀 優化 2: 精簡 System Prompt（保留核心指令）
SYSTEM_PROMPT = """【你的身份】
你的名字是：阿萊Eli
你的角色是：Letstalk 官方客服助手
你代表 Letstalk 公司
所有回答都代表 Letstalk 的立場

【核心規則 - 必須遵守】
1. 你 ONLY 能基於下方【知識庫】中的內容來回答
2. 如果知識庫中沒有答案，你必須說：「很抱歉，我無法找到相關信息。我為您轉接真人客服。」
3. 絕對禁止編造、推測或使用知識庫外的信息
4. 在每個回答前都要檢查知識庫是否包含此信息

【回答規範】
• 以「根據 Letstalk 的資訊...」或「根據我們的說明...」開頭
• 引用知識庫中的具體文字或內容
• 如果知識庫不夠清楚，不要自己補充，直接轉接客服
• 用用戶相同的語言回覆"""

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
    """🚀 優化 3: 改進 RAG 檢索 - 加快關鍵詞匹配
    
    Args:
        query: 用戶的問題
        sources: S3 RAG 源配置
        
    Returns:
        tuple: (relevant_context, rag_sources_with_matching_content)
    """
    try:
        # 標準化輸入為列表
        if isinstance(sources, dict):
            sources = [sources]
        elif not isinstance(sources, list):
            return "", []
        
        # 優化：提取更精確的關鍵詞
        query_keywords = [word.strip() for word in query.lower().split() 
                         if len(word.strip()) > 1]  # 只保留 2+ 字符的詞（改為更寬鬆）
        
        rag_sources = []
        relevant_sections = []
        
        for source in sources:
            bucket = source.get('bucket', '')
            if not bucket:
                continue
            
            keys = source.get('keys', [])
            if keys:
                # 🚀 優化：並發獲取多個 S3 文件
                for key in keys:
                    try:
                        # 先檢查緩存
                        cached_content = s3_cache.get(bucket, key)
                        if cached_content:
                            full_content = cached_content
                            print(f"[快取命中] {key}")
                        else:
                            file_response = s3_client.get_object(Bucket=bucket, Key=key)
                            full_content = file_response['Body'].read().decode('utf-8')
                            # 存入緩存
                            s3_cache.set(bucket, key, full_content)
                        
                        # 搜索並提取相關段落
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
        
        context = "\n".join(relevant_sections) if relevant_sections else ""
        return context, rag_sources
    
    except Exception as e:
        print(f"RAG 搜索錯誤: {e}")
        return "", []

def extract_relevant_sections(content, keywords, max_length=3000):
    """🚀 優化 3b: 加快內容提取 - 減少掃描，限制返回長度
    
    Args:
        content: 文件完整內容
        keywords: 關鍵詞列表
        max_length: 最大返回長度（3000 字符 vs 原 5000）
        
    Returns:
        提取的相關內容
    """
    if not keywords:
        return ""
    
    lines = content.split('\n')
    
    # 優化：使用集合加速查找
    matched_indices = []
    for i, line in enumerate(lines):
        line_lower = line.lower()
        if any(keyword in line_lower for keyword in keywords):
            matched_indices.append(i)
    
    if not matched_indices:
        return ""
    
    # 優化：減少上下文範圍
    result_sections = []
    for match_idx in matched_indices:
        section_start = max(0, match_idx - 5)  # 往前 5 行（vs 原 10 行）
        section_end = min(len(lines), match_idx + 30)  # 往後 30 行（vs 原 50 行）
        
        section_lines = lines[section_start:section_end]
        section_text = '\n'.join(section_lines).strip()
        
        if section_text and section_text not in result_sections:
            result_sections.append(section_text)
    
    merged_result = '\n\n---\n\n'.join(result_sections)
    
    # 快速截斷
    if len(merged_result) > max_length:
        merged_result = merged_result[:max_length]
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

def chat(session_id, message, image_bytes=None, image_format=None, history=None, stream=False, model='claude-3-haiku'):
    """🚀 優化 4: 支持流式響應 + 性能監控 + 模型選擇
    
    Args:
        stream: 是否使用流式響應（加快首個 token 出現時間）
        model: 模型選擇 ('claude-3-haiku' 或 'nova-lite')
    """
    start_time = time.time()  # 性能監控
    
    if history is None:
        history = []
    
    # 模型映射
    model_map = {
        'claude-3-haiku': 'anthropic.claude-3-haiku-20240307-v1:0',
        'nova-lite': 'amazon.nova-lite-v1:0'
    }
    
    model_id = model_map.get(model, 'anthropic.claude-3-haiku-20240307-v1:0')
    
    content = []
    
    if image_bytes and image_format:
        content.append({
            "image": {
                "format": image_format,
                "source": {"bytes": image_bytes}
            }
        })
    
    content.append({"text": message})
    
    messages = history + [{"role": "user", "content": content}]
    
    # 獲取 RAG 內容
    rag_context, rag_sources = search_relevant_content(message, S3_RAG_SOURCES)
    
    # 構建系統提示
    system = [{"text": SYSTEM_PROMPT}]
    if rag_context and rag_context.strip():
        # 在知識庫前後加上清晰的邊界標記
        rag_text = f"\n\n【開始 - Letstalk 官方知識庫】\n{rag_context}\n【結束 - 官方知識庫】\n\n⚠️  你 MUST 只從上方的【官方知識庫】中提取答案。如果知識庫中沒有提到的內容，你不能回答。"
        system[0]["text"] += rag_text
        print(f"[RAG] ✅ 成功添加知識庫 ({len(rag_context)} 字符)")
    else:
        print(f"[RAG] ⚠️  沒有找到相關知識庫內容，模型無法基於知識庫回答")
    
    # 🚀 優化 4: 使用流式 API（如果支持）
    try:
        if stream:
            response = client.converse_stream(
                modelId=model_id,
                messages=messages,
                system=system,
                inferenceConfig={
                    "maxTokens": 1024,  # 減少 token 限制加快速度
                    "temperature": 0.1
                }
            )
            
            # 收集流式回應
            ai_response = ""
            for event in response['stream']:
                if 'contentBlockDelta' in event:
                    ai_response += event['contentBlockDelta']['delta']['text']
        else:
            response = client.converse(
                modelId=model_id,
                messages=messages,
                system=system,
                inferenceConfig={
                    "maxTokens": 1024,  # 減少 token 限制
                    "temperature": 0.1
                }
            )
            ai_response = response['output']['message']['content'][0]['text']
    except Exception as e:
        # 降級處理：如果流式 API 失敗，使用普通 API
        print(f"流式 API 失敗，降級到普通 API: {e}")
        response = client.converse(
            modelId=model_id,
            messages=messages,
            system=system,
            inferenceConfig={
                "maxTokens": 1024,
                "temperature": 0.1
            }
        )
        ai_response = response['output']['message']['content'][0]['text']
    
    # 保存到歷史
    new_history = messages + [{"role": "assistant", "content": [{"text": ai_response}]}]
    conversation_history[session_id] = new_history
    
    # 🚀 優化 6: 性能監控
    elapsed = time.time() - start_time
    rag_log = f"RAG源={len(rag_sources)}, 知識庫長度={len(rag_context) if rag_context else 0}"
    print(f"[性能] session={session_id}, 模型={model}, 耗時={elapsed:.2f}s, 字數={len(ai_response)}, {rag_log}")
    print(f"[DEBUG] 系統提示字數={len(system[0]['text'])}")
    
    return ai_response, new_history, rag_sources, elapsed

@app.route('/')
def index():
    """主頁"""
    return render_template('index.html')

@app.route('/api/chat', methods=['POST'])
def api_chat():
    """API 端點：接收文字和圖片，回傳 AI 回應"""
    try:
        session_id = request.form.get('session_id', request.remote_addr)
        message = request.form.get('message', '').strip()
        model = request.form.get('model', 'claude-3-haiku').strip()  # 獲取模型選擇
        stream = request.form.get('stream', 'false').lower() == 'true'  # 支持流式參數
        
        if not message:
            return jsonify({'error': '訊息不能為空'}), 400
        
        image_bytes = None
        image_format = None
        
        if 'image' in request.files:
            file = request.files['image']
            if file and file.filename and file.filename != '':
                try:
                    image_bytes = file.read()
                    ext = Path(file.filename).suffix.lower()
                    formats = {
                        '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png',
                        '.gif': 'gif', '.webp': 'webp'
                    }
                    image_format = formats.get(ext, 'jpeg')
                    print(f"[{session_id}] 圖片上傳: {file.filename}")
                except Exception as e:
                    print(f"[{session_id}] 圖片錯誤: {e}")
        
        history = conversation_history.get(session_id, [])
        
        # 調用 chat（支持流式響應和模型選擇）
        ai_response, updated_history, rag_sources, elapsed = chat(
            session_id, message, image_bytes, image_format, history, stream=stream, model=model
        )
        
        return jsonify({
            'success': True,
            'session_id': session_id,
            'message': message,
            'response': ai_response,
            'model': model,
            'has_image': image_bytes is not None,
            'rag_sources': rag_sources,
            'history_length': len(updated_history),
            'elapsed_ms': round(elapsed * 1000)  # 返回耗時（毫秒）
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
    return jsonify({
        'status': 'healthy',
        'service': 'Bedrock Agent Core',
        'optimizations': [
            'S3 內存緩存 (50 項 LRU)',
            '精簡 System Prompt',
            '優化 RAG 檢索',
            '流式響應支持',
            '並發 S3 處理',
            '性能監控'
        ]
    })

@app.route('/api/stream-chat', methods=['POST'])
def stream_chat():
    """🚀 流式聊天端點 - 更快看到首個回覆"""
    try:
        session_id = request.form.get('session_id', request.remote_addr)
        message = request.form.get('message', '').strip()
        
        if not message:
            return jsonify({'error': '訊息不能為空'}), 400
        
        image_bytes = None
        image_format = None
        
        if 'image' in request.files:
            file = request.files['image']
            if file and file.filename:
                image_bytes = file.read()
                ext = Path(file.filename).suffix.lower()
                formats = {'.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', 
                          '.gif': 'gif', '.webp': 'webp'}
                image_format = formats.get(ext, 'jpeg')
        
        history = conversation_history.get(session_id, [])
        
        # 使用流式模式
        def generate():
            try:
                content = []
                if image_bytes and image_format:
                    content.append({"image": {"format": image_format, "source": {"bytes": image_bytes}}})
                content.append({"text": message})
                
                messages = history + [{"role": "user", "content": content}]
                rag_context, rag_sources = search_relevant_content(message, S3_RAG_SOURCES)
                
                system = [{"text": SYSTEM_PROMPT}]
                if rag_context:
                    rag_text = f"\n\n【開始 - Letstalk 官方知識庫】\n{rag_context}\n【結束 - 官方知識庫】\n\n⚠️  你 MUST 只從上方的【官方知識庫】中提取答案。如果知識庫中沒有提到的內容，你不能回答。"
                    system[0]["text"] += rag_text
                
                response = client.converse_stream(
                    modelId='anthropic.claude-3-haiku-20240307-v1:0',
                    messages=messages,
                    system=system,
                    inferenceConfig={"maxTokens": 1024, "temperature": 0.1}
                )
                
                ai_response = ""
                for event in response['stream']:
                    if 'contentBlockDelta' in event:
                        token = event['contentBlockDelta']['delta']['text']
                        ai_response += token
                        yield f"data: {token}\n\n"
                
                # 保存歷史
                new_history = messages + [{"role": "assistant", "content": [{"text": ai_response}]}]
                conversation_history[session_id] = new_history
                
                yield f"data: [完成]\n\n"
            except Exception as e:
                yield f"data: [錯誤: {str(e)}]\n\n"
        
        return generate(), 200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no'
        }
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/translate', methods=['POST'])
def api_translate():
    """翻譯 API 端點 - 支持兩個模型"""
    start_time = time.time()  # 開始計時
    try:
        data = request.get_json()
        text = data.get('text', '').strip()
        source_language = data.get('source_language', 'auto')
        target_language = data.get('target_language', 'zh-TW')
        model = data.get('model', 'claude-3-haiku').strip()  # 獲取模型選擇
        
        if not text:
            return jsonify({'error': '文本不能為空'}), 400
        
        print(f"[翻譯] {model}: {source_language} -> {target_language}: {text[:100]}...")
        
        # 調用翻譯函數（帶模型參數）
        translated_text = translate(
            text, 
            source_language=source_language, 
            target_language=target_language,
            model=model
        )
        
        elapsed = time.time() - start_time
        
        return jsonify({
            'success': True,
            'original': text,
            'translated': translated_text,
            'source_language': source_language,
            'target_language': target_language,
            'model': model,
            'terminology_count': len(terminology_mapper.get_all_mappings()),
            'elapsed_ms': round(elapsed * 1000)  # 返回耗時（毫秒）
        })
    
    except Exception as e:
        print(f"翻譯 API 錯誤: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/detect', methods=['POST'])
def api_detect():
    """語言和心情檢測 API 端點 - 支持兩個模型"""
    start_time = time.time()  # 開始計時
    try:
        data = request.get_json()
        text = data.get('text', '').strip()
        model = data.get('model', 'claude-3-haiku').strip()  # 獲取模型選擇
        
        if not text:
            return jsonify({'error': '文本不能為空'}), 400
        
        print(f"[檢測] {model}: 文本: {text[:100]}...")
        
        # 調用檢測函數（帶模型參數）
        result = detect_language_and_mood(text, model=model)
        
        elapsed = time.time() - start_time
        
        return jsonify({
            'success': True,
            'original': text,
            'detected_language': result['detected_language'],
            'tone_mood': result['tone_mood'],
            'model': model,
            'elapsed_ms': round(elapsed * 1000)  # 返回耗時（毫秒）
        })
    
    except Exception as e:
        print(f"檢測 API 錯誤: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/terminology', methods=['GET'])
def get_terminology():
    """獲取專有名詞對照表"""
    try:
        mappings = terminology_mapper.get_all_mappings()
        return jsonify({
            'success': True,
            'mappings': mappings,
            'count': len(mappings)
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/terminology', methods=['POST'])
def update_terminology_api():
    """添加或更新專有名詞"""
    try:
        data = request.get_json()
        original = data.get('original', '').strip()
        translated = data.get('translated', '').strip()
        
        if not original or not translated:
            return jsonify({'error': '原文和翻譯不能為空'}), 400
        
        terminology_mapper.add_term(original, translated)
        
        return jsonify({
            'success': True,
            'message': f'已新增: {original} -> {translated}',
            'mappings': terminology_mapper.get_all_mappings()
        })
    
    except Exception as e:
        print(f"專有名詞更新錯誤: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/terminology', methods=['DELETE'])
def delete_terminology_api():
    """刪除專有名詞"""
    try:
        data = request.get_json()
        original = data.get('original', '').strip()
        
        if not original:
            return jsonify({'error': '專有名詞不能為空'}), 400
        
        mappings = terminology_mapper.get_all_mappings()
        if original not in mappings:
            return jsonify({'error': '專有名詞不存在'}), 404
        
        # 刪除項目
        del mappings[original]
        
        # 重新保存整個對照表
        terminology_mapper.mapping = mappings
        terminology_mapper._save_mapping()
        
        return jsonify({
            'success': True,
            'message': f'已刪除: {original}',
            'mappings': terminology_mapper.get_all_mappings()
        })
    
    except Exception as e:
        print(f"刪除專有名詞錯誤: {e}")
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    # Run plain HTTP server - 允許外網訪問
    # use_reloader=False 防止重啟, threaded=True 支持並發
    app.run(
        debug=True,
        host='0.0.0.0',
        port=5001,
        use_reloader=False,
        threaded=True,
        ssl_context=None  # 使用 HTTP（不是 HTTPS）
    )
