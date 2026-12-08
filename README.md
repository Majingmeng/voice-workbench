# 配音工作台 · 源码仓库

协作开发用。只放源码，不放配置、密钥、构建产物。

## 结构

| 路径 | 说明 |
|---|---|
| `app.py` | 本地壳（pywebview），启动桌面窗口 |
| `server.py` | 服务端：接口、音色库、用量 |
| `client.py` | 客户端连接逻辑 |
| `新UI源码/src/` | 前端源码（React + TypeScript） |
| `新UI源码/*.mjs` | E2E / 截图脚本 |

## 跑起来

```bash
# 前端
cd 新UI源码
npm i
npm run dev      # 开发
npm run build    # 出 dist

# 后端
pip install -r requirements.txt
python app.py
```

服务端启动需要本地 `config.json`，不在仓库里，找对接人要。

## 规则

- 视觉以 Figma 为准，原型图不能替代
- 按 voice_id 操作音色，不按名字
- 提交前跑一次 `npm run build`，能过再提
- 不要提交 config / users.db / node_modules / dist

## 同步方式

每次部署 8767 成功后，源码会自动提交并推送到本仓库。部署失败时不会提交。

```bash
python deploy_sync.py _deploy_8767_xxx.py "改了什么"
```
