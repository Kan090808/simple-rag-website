import boto3
import json
import os
from pathlib import Path

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')
s3_client = boto3.client('s3', region_name='ap-northeast-1')
bedrock_agent = boto3.client('bedrock-agent-runtime', region_name='ap-northeast-1')

# 專有名詞對照表存儲路徑
TERMINOLOGY_FILE = 'terminology_mapping.json'

class TerminologyMapper:
    """管理專有名詞翻譯對照表"""
    
    def __init__(self, file_path=TERMINOLOGY_FILE):
        self.file_path = file_path
        self.mapping = self._load_mapping()
    
    def _load_mapping(self):
        """從文件加載對照表"""
        if os.path.exists(self.file_path):
            try:
                with open(self.file_path, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except Exception as e:
                print(f"加載對照表失敗: {e}")
                return {}
        return {}
    
    def _save_mapping(self):
        """保存對照表到文件"""
        try:
            with open(self.file_path, 'w', encoding='utf-8') as f:
                json.dump(self.mapping, f, ensure_ascii=False, indent=2)
        except Exception as e:
            print(f"保存對照表失敗: {e}")
    
    def add_term(self, original, translated):
        """新增或更新專有名詞"""
        self.mapping[original.strip()] = translated.strip()
        self._save_mapping()
        print(f"已新增: {original} -> {translated}")
    
    def get_term(self, original):
        """取得已翻譯的術語"""
        return self.mapping.get(original.strip())
    
    def get_context_string(self):
        """取得對照表作為上下文字符串"""
        if not self.mapping:
            return ""
        
        mapping_text = "【已知的專有名詞對照表】\n"
        for original, translated in self.mapping.items():
            mapping_text += f"- {original} -> {translated}\n"
        return mapping_text
    
    def extract_and_update_terms(self, source_text, translated_text):
        """自動提取和更新新的專有名詞映射
        
        這個方法可以在翻譯後手動調用，以記錄新的專有名詞翻譯
        """
        # 這是一個簡化的實現，實際使用時可能需要更複雜的邏輯
        # 例如使用 NER（命名實體識別）來自動提取專有名詞
        pass
    
    def get_all_mappings(self):
        """獲取所有對照表"""
        return self.mapping.copy()

# 初始化對照表管理器
terminology_mapper = TerminologyMapper()

def translate(text, source_language='auto', target_language='zh-TW', custom_instructions=None):
    """翻譯文本，確保專有名詞準確性
    
    Args:
        text: 要翻譯的文本
        source_language: 源語言 ('auto' 表示自動檢測)
        target_language: 目標語言 (預設為繁體中文)
        custom_instructions: 自定義指示 (可選)
    
    Returns:
        翻譯後的文本
    """
    
    # 語言代碼對應
    language_names = {
        'auto': '原文語言',
        'English': '英文',
        'zh-TW': '繁體中文',
        '繁體中文': '繁體中文',
        'zh-CN': '簡體中文',
        '簡體中文': '簡體中文',
        '中文': '繁體中文',
        '日文': '日文',
        'Japanese': '日文',
        '韓文': '韓文',
        'Korean': '韓文',
        '法文': '法文',
        'French': '法文',
        '德文': '德文',
        'German': '德文',
        '西班牙文': '西班牙文',
        'Spanish': '西班牙文'
    }
    
    # 規範化語言名稱
    source_lang_display = language_names.get(source_language, source_language)
    target_lang_display = language_names.get(target_language, target_language)
    
    # 構建系統提示 - 明確指示只用目標語言回答
    system_prompt = f"""你是一個專業的翻譯專家，精通多種語言。

【翻譯任務】
將用戶提供的文本從{source_lang_display}翻譯為{target_lang_display}。

【最重要的規則】
⚠️ 你的回答必須100%使用{target_lang_display}，只回答翻譯後的文本，不要有任何其他語言的內容
⚠️ 不要添加任何解釋、評論、或額外說明
⚠️ 只輸出翻譯結果

【翻譯標準】
1. 翻譯必須準確、自然、符合{target_lang_display}的表達習慣
2. 保留原文的語氣和風格
3. 對數字、日期、URL 等內容保持不變
4. 適當處理文化差異和習語

【專有名詞處理】
{terminology_mapper.get_context_string() if terminology_mapper.get_context_string() else '尚無已知專有名詞對照表。'}

【重要提示】
- 如果專有名詞對照表中有提到的術語，必須使用對照表中的翻譯
- 如果遇到新的專有名詞，請使用業界標準翻譯或適當的音譯

{f'【自定義指示】{custom_instructions}' if custom_instructions else ''}

【最後提醒】
只輸出翻譯後的文本，不要輸出原文或任何其他內容。"""
    
    try:
        response = client.converse(
            modelId='anthropic.claude-3-haiku-20240307-v1:0',
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"text": f"翻譯以下文本：\n\n{text}"}
                    ]
                }
            ],
            system=[{"text": system_prompt}],
            inferenceConfig={
                "maxTokens": 2048,
                "temperature": 0.1  # 降低隨機性，確保翻譯一致性
            }
        )
        
        translated_text = response['output']['message']['content'][0]['text']
        return translated_text
    
    except Exception as e:
        print(f"翻譯錯誤: {e}")
        raise

def update_terminology(original, translated):
    """手動更新專有名詞對照表"""
    terminology_mapper.add_term(original, translated)

def get_terminology_mappings():
    """獲取所有專有名詞對照表"""
    return terminology_mapper.get_all_mappings()

# 使用範例
if __name__ == "__main__":
    print("🌍 AWS Bedrock 翻譯助手 - 支持專有名詞對照表")
    print("=" * 50)
    
    # 初始化一些常見的技術術語
    default_terms = {
        "machine learning": "機器學習",
        "artificial intelligence": "人工智能",
        "cloud computing": "雲計算",
        "data science": "數據科學",
        "API": "API",
        "microservices": "微服務"
    }
    
    # 如果對照表為空，先添加預設術語
    if not terminology_mapper.get_all_mappings():
        print("\n📚 初始化預設專有名詞對照表...")
        for eng, zh in default_terms.items():
            terminology_mapper.add_term(eng, zh)
    
    print("\n當前專有名詞對照表:")
    for original, translated in terminology_mapper.get_all_mappings().items():
        print(f"  {original} -> {translated}")
    
    print("\n" + "=" * 50)
    
    # 翻譯範例
    test_text = """Machine learning is a subset of artificial intelligence that focuses on developing algorithms 
and statistical models that enable computers to learn from and make predictions based on data, 
without being explicitly programmed."""
    
    print(f"\n原文:\n{test_text}\n")
    
    print("正在翻譯...")
    result = translate(test_text, source_language='English', target_language='繁體中文')
    print(f"\n翻譯結果:\n{result}\n")
    
    # 交互式添加新術語
    print("=" * 50)
    print("💡 新增專有名詞對照 (輸入 'quit' 結束):")
    while True:
        original = input("輸入原文術語 (英文): ").strip()
        if original.lower() == 'quit':
            break
        if not original:
            continue
        
        translated = input("輸入翻譯 (中文): ").strip()
        if not translated:
            continue
        
        terminology_mapper.add_term(original, translated)
