# -*- coding: utf-8 -*-
import boto3

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')

def detect_language_and_mood(text, model='claude-3-haiku'):
    """檢測文本的語言和心情
    
    Args:
        text: 要分析的文本
        model: 使用的模型 ('claude-3-haiku' 或 'nova-lite')
    
    Returns:
        dict: 包含以下鍵值
        - 'detected_language': 檢測到的語言
        - 'tone_mood': 文本的語氣和心情
    """
    
    # 模型映射
    model_map = {
        'claude-3-haiku': 'anthropic.claude-3-haiku-20240307-v1:0',
        'nova-lite': 'amazon.nova-lite-v1:0'
    }
    model_id = model_map.get(model, 'anthropic.claude-3-haiku-20240307-v1:0')
    
    system_prompt = """你是一個專業的語言和情感分析專家。

【任務】
請完成以下兩項任務：
1. 檢測文本使用的語言
2. 分析文本的語氣和心情

【回答格式】
請按照以下格式回答（必須完全按照此格式，用 === 分隔）：

[語言]
<檢測到的語言名稱，例如：繁體中文、英文、日文等>

[語氣心情]
<語氣和心情的描述，例如：親切溫暖、嚴肅正式、詼諧幽默、傷感憂鬱、中立客觀等>

【語言檢測指南】
- 準確識別文本的語言（繁體中文、簡體中文、英文、日文、韓文、法文、德文、西班牙文等）
- 如果是混合語言，請識別主要語言
- 要注意方言和地域特色

【語氣心情分析指南】
- 分析整體的情感基調
- 考慮語氣、詞彙選擇、標點符號等因素
- 簡明扼要地描述心情狀態
- 可以使用多個詞語組合來描述複雜的情緒

【重要提示】
- 只輸出上述格式的結果
- 語言名稱要清楚明確
- 心情描述要簡潔但準確
"""
    
    try:
        response = client.converse(
            modelId=model_id,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"text": f"請檢測以下文本的語言和分析其語氣心情：\n\n{text}"}
                    ]
                }
            ],
            system=[{"text": system_prompt}],
            inferenceConfig={
                "maxTokens": 512,
                "temperature": 0.1  # 降低隨機性，確保準確性
            }
        )
        
        response_text = response['output']['message']['content'][0]['text']
        
        # 解析回答
        detected_language = ""
        tone_mood = ""
        
        # 使用簡單的分割方式解析回答
        sections = response_text.split('[')
        
        for section in sections:
            if section.startswith('語言]'):
                detected_language = section.replace('語言]', '').strip()
                # 找到下一個 [ 符號，截斷
                if '[' in detected_language:
                    detected_language = detected_language.split('[')[0].strip()
            elif section.startswith('語氣心情]'):
                tone_mood = section.replace('語氣心情]', '').strip()
                # 移除多餘的尾部內容
                if '[' in tone_mood:
                    tone_mood = tone_mood.split('[')[0].strip()
        
        return {
            'detected_language': detected_language,
            'tone_mood': tone_mood
        }
    
    except Exception as e:
        print(f"檢測錯誤: {e}")
        raise

# 使用範例
if __name__ == "__main__":
    print("🔍 語言和心情偵測助手")
    print("=" * 50)
    
    # 測試文本
    test_texts = [
        "你好！今天天氣真好，我心情很好！",
        "I'm so frustrated with this situation. It's absolutely terrible!",
        "Bonjour, comment allez-vous? Je suis très heureux de vous rencontrer.",
        "お疲れ様です。今日もお仕事頑張りましたね。"
    ]
    
    for text in test_texts:
        print(f"\n原文: {text}\n")
        result = detect_language_and_mood(text)
        print(f"語言: {result['detected_language']}")
        print(f"語氣心情: {result['tone_mood']}")
        print("-" * 50)
