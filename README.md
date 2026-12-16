# Orca Direct

基于 [StablyAI/Orca v1.4.310](https://github.com/stablyai/orca/tree/7c936cc5dd3f0223d0841aba906aa9f738243b04) 的非官方定制版。支持按编程工具或聊天选择中转站和模型。

[下载最新版本](https://github.com/feng-qinxiang/Orca-Direct/releases/latest) · [构建记录](https://github.com/feng-qinxiang/Orca-Direct/actions/workflows/direct.yml)

## 安装

手动升级前请保存工作，并在 Releases 对照 SHA-256 校验值。双击安装包打开向导，确认安装后，Direct.11 起的安装器会请求目标应用正常退出并等待文件释放。请处理未保存的提示。Windows 上 Direct.10 及更早版本有多个窗口或已最小化到托盘时，可能仍需手动退出。安装完成后请启动 Orca Direct。

- macOS Apple 芯片版下载 `Orca-Direct-macOS-arm64.pkg`。在系统安装器里选择仅为自己安装或为本机所有用户安装。升级时请选择与旧版相同的范围，原来拖入系统“应用程序”的用户请选择所有用户。安装包无开发者签名，应用为本地签名，未经 Apple 公证，系统可能阻止安装。也可下载 `Orca-Direct-macOS-arm64.zip` 解压后手动拖入“应用程序”。
- Windows x64 版下载 `Orca-Direct-Windows-x64-Setup.exe`。选择安装范围、确认安装目录，再点击“安装”。此安装包没有商业代码签名，系统可能显示未知发布者。

应用使用独立的产品名和配置目录，仍会使用本机已安装的 CLI 和它们的用户环境。

Direct.10 及更早版本请从上方链接手动升级一次。此后在已配置更新公钥的版本中，点击“更新并重启”会从本仓库下载对应平台的更新，核验发布签名和文件摘要，保存窗口状态，退出并安装新版，再重新打开。若重启会中断正在运行的任务，应用会保持打开，重试时会重新校验并复用完整的下载。系统仍可能要求管理员授权。若安装目录不可写，请用发布页的安装包升级。可在设置中关闭后台检查。

维护者发布时，构建任务需要仓库变量 `DIRECT_UPDATE_PUBLIC_KEY`（Ed25519 公钥，SPKI DER 的 Base64）。从两个平台收齐 ZIP、PKG 和 EXE 后，在本机通过环境变量提供同一公钥和 `DIRECT_UPDATE_PRIVATE_KEY`（由钥匙串读取的 PKCS8 DER 的 Base64），执行 `node config/sign-direct-release.mjs <发布标签> <附件目录>`。将生成的 `Direct-update.json`、`SHA256SUMS.txt` 和三个安装文件一起上传。请保留原签名密钥，以便已安装的版本继续验证更新。

## 使用

1. 在设置 → AI 提供商账户 → 自定义中转站与模型，添加 API 基础地址和密钥。支持获取模型列表或手动输入模型 ID。
2. 分别设置 Claude Code、Codex、Gemini CLI、OpenCode、OpenCode 2 和 DeepSeek Harness（DSH）的默认供应商和模型。DSH 聊天需要本机安装 DeepSeek Harness，中转站使用 OpenAI Chat Completions。终端另需安装 dsh-tui。
3. 如果供应商只提供 OpenAI Chat Completions，为 Claude Code 或 Codex 勾选本地协议转换。原生协议可直接连接。转换仅支持可映射的文本、图片和工具调用，部分服务端工具和有状态请求不兼容。
4. 点击本机原生聊天输入框底部的模型名称，在左侧选择工具，按站点搜索模型。切换工具后，下次发送时才交接，可以在发送前取消。Claude Code 支持为子智能体单独选择中转站，默认跟随主模型。切换供应商后，历史消息和工具上下文可能发送到新地址，请确认目标可信。
5. 在模型设置中填写别名、标记收藏、限制可用工具或覆盖站点的默认协议。按供应商实际支持的范围填写上下文和思考档位，再在聊天中按需调整。DSH 只显示明确配置的思考档位，不提供 Fast。
6. 在支持电脑下发聊天界面的已配对手机上，打开电脑本地的原生聊天，点输入框下方的模型名称 →「中转站模型」。可按站点名、别名或模型 ID 搜索。Claude Code 的子智能体也可单独选择。电脑和手机共用该聊天的选择，手机无需填写供应商密钥。切换前请处理待确认请求并发送或移除排队消息。

供应商密钥由 macOS 钥匙串或 Windows DPAPI 保护。请在运行编程工具的电脑上配置。远程会话和 WSL 终端不在本地中转站适配范围。请勿将密钥、个人配置或聊天记录发到 Issues。

## 构建与许可

使用 Node.js 24 和项目指定的 pnpm。两端的依赖、测试、原生组件和打包步骤见 [GitHub Actions 工作流](.github/workflows/direct.yml)。发布时保留上游 MIT 许可和版权声明，详见 [LICENSE](LICENSE)。本项目与上游官方发行渠道独立。
