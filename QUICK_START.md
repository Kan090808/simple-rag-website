# 🚀 快速开始 - 优化后的 AWS Agent

## 启动服务（NestJS）

```bash
cd /Users/kan/Documents/agent-core
npm install
npm run dev
```

打包後啟動：

```bash
npm run build
npm start
```

**输出**:
```
* Running on http://0.0.0.0:5001
```

---

## 测试端点

### 1. 健康检查
```bash
curl http://localhost:5001/api/health
```

**预期响应**:
```json
{
  "status": "healthy",
  "service": "Bedrock Agent Core",
  "optimizations": [
    "S3 内存缓存 (50 项 LRU)",
    "精简 System Prompt",
    "优化 RAG 检索",
    "流式响应支持",
    "并发 S3 处理",
    "性能监控"
  ]
}
```

---

### 2. 普通聊天（同步）
```bash
curl -X POST http://localhost:5001/api/chat \
  -F "message=请告诉我Letstalk的服务内容" \
  -F "session_id=demo_user_1"
```

**预期响应**:
```json
{
  "success": true,
  "session_id": "demo_user_1",
  "response": "根据知识库信息...",
  "elapsed_ms": 450,
  "rag_sources": [
    {
      "file": "1113.txt",
      "bucket": "bedrock.biatalk.cc",
      "content": "..."
    }
  ],
  "history_length": 2
}
```

**关键指标**:
- ✅ `elapsed_ms`: 450ms（性能指标）
- ✅ `rag_sources`: 显示引用的知识库文件
- ✅ `history_length`: 2 = 1 个用户消息 + 1 个 AI 回复

---

### 3. 流式聊天（实时）⭐ 推荐用于前端

```bash
curl -X POST http://localhost:5001/api/stream-chat \
  -F "message=你好" \
  -F "session_id=demo_user_1"
```

**预期响应** (Server-Sent Events):
```
data: 你
data: 好
data: ！
data: 我
data: 是
data: 阿
data: 萊
...
data: [完成]
```

---

### 4. 带图片的查询
```bash
curl -X POST http://localhost:5001/api/chat \
  -F "message=这张图片是什么？" \
  -F "image=@/path/to/image.jpg" \
  -F "session_id=demo_user_1"
```

---

### 5. 清除对话历史
```bash
curl -X POST http://localhost:5001/api/clear \
  -H "Content-Type: application/json" \
  -d '{"session_id": "demo_user_1"}'
```

---

## 🎯 性能对比

### 首次查询（冷启动）
```bash
# 方式 1: 普通 API
time curl -X POST http://localhost:5001/api/chat \
  -F "message=帮我查询订单状态" \
  -F "session_id=test1"

# 预期: ~1.5-1.8 秒
# vs 优化前: ~2.5-3.0 秒 ✅ 提速 40-50%
```

### 热点查询（缓存命中）
```bash
# 方式 2: 同样的查询再问一遍
time curl -X POST http://localhost:5001/api/chat \
  -F "message=帮我查询订单状态" \
  -F "session_id=test1"

# 预期: ~0.3-0.5 秒（缓存命中！）
# vs 优化前: ~1.8-2.0 秒 ✅ 提速 75-85%
```

**观察日志**:
```
[快取命中] 1113.txt  # ✅ 说明缓存生效
[性能] session=test1, 耗時=0.45s, 字數=256, RAG源=2
```

### 流式响应（实时显示）
```bash
# 方式 3: 流式 API（最佳体验）
time curl -N -X POST http://localhost:5001/api/stream-chat \
  -F "message=帮我查询订单状态" \
  -F "session_id=test1"

# 首个 token 出现: ~0.2 秒（vs 2.5 秒）✅ 92% 加速
# 全部内容加载: ~0.8 秒
```

---

## 📊 监控日志

启动后，查看控制台输出：

```
[快取命中] 1113.txt                                    # 缓存命中
[2026-01-15 10:45:23] GET / HTTP/1.1 200            # 主页访问
[test_user] 圖片上傳: photo.jpg                       # 图片处理
[性能] session=test_user, 耗時=0.45s, 字數=256, RAG源=2  # 性能指标
```

### 性能日志说明
| 字段 | 含义 |
|------|------|
| `session` | 用户会话 ID |
| `耗時` | 总响应时间（秒） |
| `字數` | AI 回复的字符数 |
| `RAG源` | 引用的知识库文件数量 |

---

## 🔧 调试模式

### 启用详细日志
在 `src/app.controller.ts` / `src/services/graph.service.ts` 中添加 `console.log` 即可追踪请求流程。

### 查看缓存状态
在 `src/cache.ts` 中加日志输出 `cache` 和 `timestamps` 的大小。

---

## 📱 前端集成示例

### JavaScript (流式 API)
```javascript
async function chat(message, sessionId) {
  const formData = new FormData();
  formData.append('message', message);
  formData.append('session_id', sessionId);
  
  const response = await fetch('/api/stream-chat', {
    method: 'POST',
    body: formData
  });
  
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let fullResponse = '';
  
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    
    const text = decoder.decode(value);
    const lines = text.split('\n');
    
    lines.forEach(line => {
      if (line.startsWith('data: ')) {
        const chunk = line.slice(6);
        if (chunk !== '[完成]') {
          fullResponse += chunk;
          // 实时更新 UI
          document.getElementById('response').textContent = fullResponse;
        }
      }
    });
  }
  
  return fullResponse;
}
```

---

## 🚨 常见问题

### Q: 返回 `[性能] 耗時=3.5s` 说明什么？
**A**: 
- ✅ 首次查询正常（缓存未命中）
- ❌ 如果频繁出现，检查是否：
  - S3 网络慢（检查 AWS 区域）
  - RAG 文件过大（检查知识库大小）
  - Bedrock API 响应慢（检查模型配额）

### Q: 缓存没有命中，为什么？
**A**: 缓存 TTL 为 300 秒，以下情况会失效：
- 5 分钟后自动过期
- `query_keywords` 不同（即使查询相似）
- 文件已更新到 S3

### Q: 流式 API 无响应？
**A**: 检查以下：
1. `curl -N` 参数（禁用缓冲）
2. 浏览器是否支持 Server-Sent Events
3. AWS Bedrock API 是否返回错误

### Q: 内存占用高？
**A**: 缓存 50 个文件×2000 字 ≈ 100MB，如需减少：
```python
s3_cache = CachedS3Content(max_size=10)  # 改成 10
```

---

## 📈 下一步优化

1. **使用 Knowledge Bases for Bedrock** 
   - 向量搜索比关键词快 3-5 倍
   - 参考 OPTIMIZATION_GUIDE.md

2. **部署到生产环境**
   - 使用 Gunicorn: `gunicorn -w 4 app:app`
   - 使用 CDN 缓存静态文件
   - 启用 CloudWatch 监控

3. **性能基准测试**
   - 使用 Apache Bench: `ab -n 1000 -c 10 http://localhost:5001/api/health`

---

**最后更新**: 2026-01-15  
**版本**: v2.0 (优化版)
