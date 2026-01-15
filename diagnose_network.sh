#!/bin/bash
# 网络诊断脚本 - 一键检查外网访问问题

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║              AWS Agent 网络诊断工具                            ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# 1. 检查服务状态
echo "1️⃣  检查服务状态..."
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if lsof -i :5001 > /dev/null 2>&1; then
    echo -e "${GREEN}✅ 服务正在运行${NC}"
    lsof -i :5001 | tail -1
else
    echo -e "${RED}❌ 服务未运行${NC}"
    echo "   启动命令: python3 app.py"
fi
echo ""

# 2. 获取本机 IP
echo "2️⃣  获取本机 IP..."
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# 尝试获取 WiFi IP (en0)
WIFI_IP=$(ifconfig en0 2>/dev/null | grep "inet " | awk '{print $2}')

if [ -n "$WIFI_IP" ]; then
    echo -e "${GREEN}✅ WiFi IP: $WIFI_IP${NC}"
else
    echo -e "${YELLOW}⚠️  WiFi 未连接${NC}"
fi

# 尝试获取以太网 IP (en1)
ETH_IP=$(ifconfig en1 2>/dev/null | grep "inet " | awk '{print $2}')

if [ -n "$ETH_IP" ]; then
    echo -e "${GREEN}✅ 以太网 IP: $ETH_IP${NC}"
fi

# 所有 IP
echo ""
echo "所有可用 IP:"
ifconfig | grep "inet " | grep -v 127.0.0.1 | awk '{print "   " $2}'
echo ""

# 3. 检查防火墙
echo "3️⃣  检查防火墙..."
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

FW_STATUS=$(defaults read /Library/Preferences/com.apple.alf globalstate 2>/dev/null)

case $FW_STATUS in
    0)
        echo -e "${GREEN}✅ 防火墙关闭${NC}"
        ;;
    1)
        echo -e "${YELLOW}⚠️  防火墙开启（仅入站被阻止）${NC}"
        ;;
    2)
        echo -e "${YELLOW}⚠️  防火墙开启（隐形模式）${NC}"
        ;;
    *)
        echo -e "${YELLOW}⚠️  无法读取防火墙状态${NC}"
        ;;
esac
echo ""

# 4. 测试本地连接
echo "4️⃣  测试本地连接..."
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if curl -s http://localhost:5001/api/health > /dev/null 2>&1; then
    echo -e "${GREEN}✅ 本地连接正常 (localhost:5001)${NC}"
else
    echo -e "${RED}❌ 本地连接失败${NC}"
fi
echo ""

# 5. 测试外网 IP 连接
echo "5️⃣  测试外网 IP 连接..."
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ -n "$WIFI_IP" ]; then
    if curl -s http://$WIFI_IP:5001/api/health > /dev/null 2>&1; then
        echo -e "${GREEN}✅ 外网 IP 连接正常 ($WIFI_IP:5001)${NC}"
    else
        echo -e "${RED}❌ 外网 IP 连接失败${NC}"
    fi
fi

if [ -n "$ETH_IP" ]; then
    if curl -s http://$ETH_IP:5001/api/health > /dev/null 2>&1; then
        echo -e "${GREEN}✅ 以太网连接正常 ($ETH_IP:5001)${NC}"
    else
        echo -e "${RED}❌ 以太网连接失败${NC}"
    fi
fi
echo ""

# 6. 测试 API 响应
echo "6️⃣  测试 API 响应..."
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if RESPONSE=$(curl -s http://localhost:5001/api/health); then
    echo -e "${GREEN}✅ API 响应正常${NC}"
    echo "   $RESPONSE" | head -3
else
    echo -e "${RED}❌ API 响应失败${NC}"
fi
echo ""

# 7. 总结
echo "7️⃣  诊断总结"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if lsof -i :5001 > /dev/null 2>&1; then
    if [ -n "$WIFI_IP" ]; then
        if curl -s http://$WIFI_IP:5001/api/health > /dev/null 2>&1; then
            echo -e "${GREEN}✅ 所有检查通过！${NC}"
            echo ""
            echo "访问地址:"
            echo "  本地: http://localhost:5001"
            echo "  外网: http://$WIFI_IP:5001"
        else
            echo -e "${YELLOW}⚠️  部分服务正常，但外网无法访问${NC}"
            echo ""
            echo "可能原因:"
            echo "  1. 防火墙阻止 → 见 NETWORK_ACCESS.md"
            echo "  2. 网络配置 → 检查 IP 地址"
            echo "  3. Flask 开发服务器限制"
            echo ""
            echo "解决方案:"
            echo "  使用 Gunicorn:"
            echo "  $ pip install gunicorn"
            echo "  $ gunicorn -b 0.0.0.0:5001 -w 4 app:app"
        fi
    else
        echo -e "${YELLOW}⚠️  无法获取网络 IP${NC}"
        echo ""
        echo "可能原因:"
        echo "  1. WiFi/以太网未连接"
        echo "  2. 网络接口禁用"
    fi
else
    echo -e "${RED}❌ 服务未运行${NC}"
    echo ""
    echo "启动服务: python3 app.py"
fi
echo ""

# 8. 快速命令参考
echo "快速命令参考"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "启动服务:        python3 app.py"
echo "用 IP 访问:      curl http://\$(ifconfig en0 | grep 'inet ' | awk '{print \$2}'):5001/api/health"
echo "使用 Gunicorn:   gunicorn -b 0.0.0.0:5001 -w 4 app:app"
echo "检查防火墙:      defaults read /Library/Preferences/com.apple.alf globalstate"
echo "关闭防火墙:      sudo defaults write /Library/Preferences/com.apple.alf globalstate -int 0"
echo ""
