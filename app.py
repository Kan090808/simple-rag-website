from flask import Flask, render_template, request, jsonify, session
import boto3
from pathlib import Path
import os

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB 圖片上限
app.secret_key = 'bedrock-agent-core-secret'  # 用於 session

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')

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

def chat(session_id, message, image_bytes=None, image_format=None, history=None):
    """發送文字或圖片+文字到 Claude，支持對話歷史"""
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
    
    response = client.converse(
        modelId='anthropic.claude-3-haiku-20240307-v1:0',
        messages=messages,
        inferenceConfig={"maxTokens": 1024}
    )
    
    ai_response = response['output']['message']['content'][0]['text']
    
    # 保存到歷史
    new_history = messages + [{"role": "assistant", "content": [{"text": ai_response}]}]
    conversation_history[session_id] = new_history
    
    return ai_response, new_history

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
        
        # 調用 chat 函數
        ai_response, updated_history = chat(session_id, message, image_bytes, image_format, history)
        
        return jsonify({
            'success': True,
            'session_id': session_id,
            'message': message,
            'response': ai_response,
            'has_image': image_bytes is not None,
            'image_format': image_format,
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
    app.run(debug=True, host='0.0.0.0', port=5001)
