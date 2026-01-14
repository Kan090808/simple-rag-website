import boto3

client = boto3.client('bedrock-runtime', region_name='ap-northeast-1')

def chat(message):
    response = client.converse(
        modelId='anthropic.claude-3-haiku-20240307-v1:0',
        messages=[{"role": "user", "content": [{"text": message}]}],
        inferenceConfig={"maxTokens": 1024}
    )
    return response['output']['message']['content'][0]['text']

user_input = input("You: ")
print("AI:", chat(user_input))