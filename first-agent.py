import boto3
from pathlib import Path

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')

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

def chat(message, image_path=None):
    """發送文字或圖片+文字到 Claude"""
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
    
    response = client.converse(
        modelId='anthropic.claude-3-haiku-20240307-v1:0',
        messages=[{"role": "user", "content": content}],
        inferenceConfig={"maxTokens": 1024}
    )
    return response['output']['message']['content'][0]['text']

# 使用範例
if __name__ == "__main__":
    print("🤖 Bedrock Claude Agent - 支持文字和圖片")
    print("=" * 50)
    
    # 純文字
    user_input = input("You: ")
    result = chat(user_input)
    print(f"AI: {result}\n")
    
    # 帶圖片
    img_path = input("輸入圖片路徑 (留空跳過): ").strip()
    if img_path:
        question = input("關於圖片的問題: ")
        result = chat(question, img_path)
        print(f"AI: {result}")