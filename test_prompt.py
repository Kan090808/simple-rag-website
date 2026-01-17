#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
测试 RAG prompt 是否被正确应用
"""
import requests
import json

BASE_URL = "http://localhost:5001"

def test_rag_prompt():
    """测试 RAG 和 prompt 是否工作"""
    
    print("="*60)
    print("测试 RAG 和 System Prompt 工作情况")
    print("="*60)
    
    # 测试问题 - 关于 Letstalk 的问题
    test_message = "請問 Letstalk 的客服電話是多少？"
    
    print(f"\n📝 测试问题: {test_message}")
    print("-" * 60)
    
    # 发送请求到两个模型
    for model in ['claude-3-haiku', 'nova-lite']:
        print(f"\n🤖 测试模型: {model}")
        
        try:
            response = requests.post(
                f"{BASE_URL}/api/chat",
                data={
                    'session_id': f'test-session-{model}',
                    'message': test_message,
                    'model': model
                },
                timeout=30
            )
            
            if response.status_code == 200:
                result = response.json()
                ai_response = result.get('response', '')
                rag_sources = result.get('rag_sources', [])
                
                print(f"✅ 成功")
                print(f"   RAG 源数量: {len(rag_sources)}")
                print(f"   回答长度: {len(ai_response)} 字符")
                print(f"   回答内容:\n   {ai_response[:200]}...")
                
                # 检查模型是否遵守了身份指示
                if '阿萊Eli' in ai_response or 'Letstalk' in ai_response or '知識庫' in ai_response or '無法找到' in ai_response:
                    print(f"   ✓ 模型似乎遵守了 prompt 指示")
                else:
                    print(f"   ⚠️  模型可能没有遵守 prompt 指示")
            else:
                print(f"❌ 错误 {response.status_code}: {response.text}")
        
        except Exception as e:
            print(f"❌ 异常: {e}")

if __name__ == '__main__':
    test_rag_prompt()
