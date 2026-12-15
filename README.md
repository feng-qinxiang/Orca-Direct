# Orca Direct

基于 [StablyAI/Orca v1.4.310](https://github.com/stablyai/orca/tree/7c936cc5dd3f0223d0841aba906aa9f738243b04) 的非官方定制版。支持按编程工具或聊天选择中转站和模型。

[下载最新版本](https://github.com/feng-qinxiang/Orca-Direct/releases/latest) · [构建记录](https://github.com/feng-qinxiang/Orca-Direct/actions/workflows/direct.yml)

## 安装

从 Direct.9 起，双击安装包会先打开向导。确认安装后才会写入应用，完成后请手动启动 Orca Direct。升级前请保存工作、退出旧版，并在 Releases 对照 SHA-256 校验值。

- macOS Apple 芯片版下载 `Orca-Direct-macOS-arm64.pkg`。在系统安装器里选择仅为自己安装或为本机所有用户安装。升级时请选择与旧版相同的范围，原来拖入系统“应用程序”的用户请选择所有用户。安装包无开发者签名，应用为本地签名，未经 Apple 公证，系统可能阻止安装。也可下载 `Orca-Direct-macOS-arm64.zip` 解压后手动拖入“应用程序”。
- Windows x64 版下载 `Orca-Direct-Windows-x64-Setup.exe`。选择安装范围、确认安装目录，再点击“安装”。此安装包没有商业代码签名，系统可能显示未知发布者。

应用使用独立的产品名和配置目录，仍会使用本机已安装的 CLI 和它们的用户环境。

从 Direct.5 起，应用通过本仓库的 GitHub Releases 检查新版。点击下载会打开对应的发布页，请选择系统对应的安装包，核对校验值后手动安装。可在设置中关闭后台检查。Direct.4 及更早版本请跳过官方 Orca 的更新提示，从上方链接手动升级。

## 使用

1. 在设置 → AI 提供商账户 → 自定义中转站与模型，添加 API 基础地址和密钥。支持获取模型列表或手动输入模型 ID。
2. 分别设置 Claude Code、Codex、Gemini CLI、OpenCode 和 OpenCode 2 默认使用的供应商和模型。
3. 如果供应商只提供 OpenAI Chat Completions，为 Claude Code 或 Codex 勾选本地协议转换。原生协议可直接连接。转换仅支持可映射的文本、图片和工具调用，部分服务端工具和有状态请求不兼容。
4. 点击本机原生聊天输入框底部的模型名称，在「中转站」中搜索并选择模型。Claude Code 支持为子智能体单独选择中转站，默认跟随主模型。切换供应商后，历史消息和工具上下文可能发送到新地址，请确认目标可信。

5. 在模型设置中为单个模型填写别名、标记收藏、限制可用工具，或覆盖站点的默认协议。Claude Code 和 Codex 转换到 Chat Completions 时可以设置思考强度，实际支持范围取决于供应商。
6. 在支持电脑下发聊天界面的已配对手机上，打开电脑本地的原生聊天，点输入框下方的模型名称 →「中转站模型」。可按站点名、别名或模型 ID 搜索。Claude Code 的子智能体也可单独选择。电脑和手机共用该聊天的选择，手机无需填写供应商密钥。切换前请处理待确认请求并发送或移除排队消息。

供应商密钥由 macOS 钥匙串或 Windows DPAPI 保护。请在运行编程工具的电脑上配置。远程会话和 WSL 终端不在本地中转站适配范围。请勿将密钥、个人配置或聊天记录发到 Issues。

## 构建与许可

使用 Node.js 24 和项目指定的 pnpm。两端的依赖、测试、原生组件和打包步骤见 [GitHub Actions 工作流](.github/workflows/direct.yml)。发布时保留上游 MIT 许可和版权声明，详见 [LICENSE](LICENSE)。本项目与上游官方发行渠道独立。
