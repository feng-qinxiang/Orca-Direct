# Orca Direct

基于 [StablyAI/Orca v1.4.309](https://github.com/stablyai/orca/tree/6c21a7f1b26fa222553c9dbaffd73342982b6369) 的非官方定制版。支持按编程工具或聊天选择中转站和模型。

[下载最新版本](https://github.com/feng-qinxiang/Orca-Direct/releases/latest) · [构建记录](https://github.com/feng-qinxiang/Orca-Direct/actions/workflows/direct.yml)

## 安装

- macOS Apple 芯片版下载 `Orca-Direct-macOS-arm64.zip`，解压后将 Orca Direct 拖入应用程序。此版本为本地签名，未经 Apple 公证。
- Windows x64 版下载 `Orca-Direct-Windows-x64-Setup.exe`。此安装包没有商业代码签名，系统可能显示未知发布者。
- 在 Releases 对照 SHA-256 校验值。更新前请退出旧的 Orca Direct。应用使用独立的产品名和配置目录，仍会使用本机已安装的 CLI 和它们的用户环境。

## 使用

1. 在设置 → AI 提供商账户 → 自定义中转站与模型，添加 API 基础地址和密钥。支持获取模型列表或手动输入模型 ID。
2. 分别设置 Claude Code、Codex、Gemini CLI、OpenCode 和 OpenCode 2 默认使用的供应商和模型。
3. 如果供应商只提供 OpenAI Chat Completions，为 Claude Code 或 Codex 勾选本地协议转换。原生协议可直接连接。转换仅支持可映射的文本、图片和工具调用，部分服务端工具和有状态请求不兼容。
4. 在本机原生聊天中可单独调整模型。Claude Code 支持为子智能体单独选择中转站，默认跟随主模型。切换供应商后，历史消息和工具上下文可能发送到新地址，请确认目标可信。

供应商密钥由 macOS 钥匙串或 Windows DPAPI 保护。请在各设备分别配置。远程会话和 WSL 终端不在本地中转站适配范围。请勿将密钥、个人配置或聊天记录发到 Issues。

## 构建与许可

使用 Node.js 24 和项目指定的 pnpm。两端的依赖、测试、原生组件和打包步骤见 [GitHub Actions 工作流](.github/workflows/direct.yml)。发布时保留上游 MIT 许可和版权声明，详见 [LICENSE](LICENSE)。本项目与上游官方发行渠道独立。
