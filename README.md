# gemini-mirror-by-cf-workers
[![Deploy to Cloudflare Workers](https://img.shields.io/badge/Deploy%20to-Cloudflare%20Workers-F38020?logo=cloudflare&logoColor=white)](https://dash.cloudflare.com)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

这是一个基于 Cloudflare Workers 构建的 Gemini 镜像/反向代理服务。**专为直连不便的网络环境优化，无需开启任何特殊代理代理，即可在大陆网络环境下直接、顺畅地访问和使用 Gemini。**（如果你在想用gemini时使用临时电脑且不想挂梯子，可以使用本自制镜像站）

> **免责声明**：本项目仅供学习、研究和个人跨地域访问测试使用。请勿用于商业用途或非法操作。

---

## ✨ 核心特性：不用花钱，不用挂梯子。

- **🇨🇳 大陆直连优化**：通过 Cloudflare 边缘节点进行中转，配置自定义域名后，可在大陆网络环境下免特殊网络环境直连。
- **轻量无服务器**：100% 运行在 Cloudflare 全球边缘网络上，无需购买独立服务器或高昂的国外 VPS。
- **全生态反代支持**：智能解析并代理 Gemini 依赖的 `gstatic.com`, `googleapis.com`, `googleusercontent.com` 等多个核心资产域名，确保静态资源、账户登录、图片上传和流式传输（Stream 实时打字效果）在大陆网络下完全正常。
- **CORS 跨域与安全策略优化**：自动修正响应头中的安全策略（如 CSP, Cross-Origin-Opener-Policy），避免因跨域导致前端功能瘫痪。

---

## 🚀 快速部署

### 📌 关键前置条件（大陆直连必看）
> ⚠️ **注意**：由于 Cloudflare 默认分配的 `*.workers.dev` 域名在大陆部分地区已被拦截，**若想在大陆网络环境顺畅直连，必须在部署后绑定一个你自己的自定义域名**。

### 方法 A：通过 Cloudflare 控制台手动部署 (最简单)

1. 登录到你的 [Cloudflare Dashboard](https://dash.cloudflare.com/)。
2. 导航至 **Workers & Pages** -> 点击 **Create Application**。
3. 选择 **Create Worker**，为你的 Worker 命名（例如 `gemini-mirror`），然后点击 **Deploy**。
4. 点击 **Edit Code** 按钮进入在线编辑器。
5. 将本项目中的 `_workers.js` 代码全部复制并覆盖粘贴到编辑器中。
6. 点击右上角的 **Save and deploy**。
7. **绑定自定义域名（关键）**：回到该 Worker 的管理页面，进入 **Settings -> Triggers -> 在 Custom Domains** 中点击 **Add Custom Domain**，绑定你自己的域名（确保该域名已接入 Cloudflare 解析）。

## 使用
1. 打开你的域名，并在后方加上/app，以运行内置html注入，防止google报ip错误。
2. 给我点个star。
