<p align="center">
  <img src="./public/lantern.svg" width="72" height="72" alt="Lantern SSH 图标">
</p>

<h1 align="center">Lantern SSH</h1>

<p align="center"><strong>在 Windows 上连接、监控和维护 Linux 服务器</strong></p>

<p align="center">
  v1.0.2 &nbsp;·&nbsp; Windows x64 &nbsp;·&nbsp; 中文界面 &nbsp;·&nbsp; 安装版与免安装版
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> &nbsp;·&nbsp;
  <a href="#日常操作">日常操作</a> &nbsp;·&nbsp;
  <a href="#ai-助手">AI 助手</a> &nbsp;·&nbsp;
  <a href="./docs/guide.md">使用指南</a> &nbsp;·&nbsp;
  <a href="#从源码运行">从源码运行</a>
</p>

![Lantern SSH 主界面，左侧按组管理主机，中间查看容器和磁盘状态，右侧监控 CPU、内存、显卡与网络](./docs/images/workspace.png)

Lantern SSH 把多标签终端、SFTP 文件管理和系统监控放在同一个窗口。切换会话时，右侧监控和底部工具会跟随当前主机。可以直接用命令行工作，也可以让 AI 助手检查磁盘、分析报错或安装软件。

*截图来自 v1.0.2 桌面端。主机、监控数据、终端输出和模型回复均使用本地演示数据。*

## 快速开始

在 GitHub **Releases** 中选择 `v1.0.2`，按使用方式下载一个文件。两种版本都已包含运行环境，无需另装 Node.js。

| 版本 | 文件 | 启动方式 |
| --- | --- | --- |
| 安装版 | `Lantern-SSH-1.0.2-Setup.exe` | 运行安装向导，选择安装目录，从开始菜单打开 |
| 免安装版 | `Lantern-SSH-1.0.2-win-x64.zip` | 解压整个目录，打开 `Lantern SSH.exe`，保留同目录的 DLL 和 `resources` |

1. 点击左上角 **＋** 或按 `Ctrl + Shift + T`。分别填写主机地址、端口和用户名。
2. 选择密码或本机 SSH 私钥，点击 **保存并连接**。只想先整理主机时，选择 **仅保存**。
3. 首次连接时，通过服务器控制台等可信渠道核对 SHA256 指纹，确认一致后再信任。下次双击主机即可连接。

本版本未进行代码签名。下载后可用 PowerShell 的 `Get-FileHash` 将文件的 SHA256 与同版的 `SHA256SUMS.txt` 进行比对。

## 日常操作

### 在两台服务器间复制文件

同时连接源主机和目标主机，在 **文件管理** 中按住 `Ctrl` 多选文件，右键选择 **复制到其他服务器**，再指定目标目录。也可以把本机文件拖进面板上传，或双击远程文本文件编辑，按 `Ctrl + S` 保存。

![SFTP 文件管理中选中 compose.yaml 和 Dockerfile，右键菜单显示复制到其他服务器](./docs/images/files.png)

### 从监听端口找到进程

在 **端口管理** 中按端口、地址或进程名筛选。比如下图的 `8000/TCP` 只监听 `127.0.0.1`，即使放行防火墙，其他主机也无法直接连接这个地址。记下 PID `6204`，切到 **进程** 就能核对启动命令和资源占用。

![端口管理分别列出监听地址、进程、PID、UFW 入站规则和 SSH 保护状态](./docs/images/ports.png)

<details>
<summary><strong>查看进程列表和设备详情</strong></summary>

进程可按 CPU、内存或 PID 排序。结束进程前请核对用户和完整命令，避免中断当前 SSH 连接。

![进程面板中按 CPU 排序的 Python 服务、Nginx 和 Redis](./docs/images/processes.png)

打开 **系统监控 → 设备详情**，查看处理器、内存插槽、显卡和显存。可用指标取决于服务器权限、驱动和采集工具。

![设备详情中的 CPU 拓扑、内存型号和 NVIDIA 显卡信息](./docs/images/hardware.png)

</details>

### 把常用操作放在手边

- **快捷操作** 提供换源、安装 Python、Node.js、Docker 等任务。执行前可核对目标主机和完整脚本。
- **常用命令** 可以收藏自己的命令，也可以选用内置的系统、Docker、网络和文件命令。点击后直接发往当前终端。
- **视图** 支持专注模式和面板尺寸调整。拖动分隔线调整布局，双击恢复默认。设置中可切换五种主题。

## AI 助手

无需模型即可用本地规则处理“检查磁盘空间”“排查端口占用”“帮我安装 Docker”等请求。需要连续分析时，打开 **设置 → AI 助手**，填写兼容 Chat Completions 的接口地址、模型名称和 API Key。本机模型可使用回环地址，例如 `http://127.0.0.1:11434/v1`。

<p align="center">
  <img src="./docs/images/assistant.png" width="29%" alt="AI 助手执行 df -h，按挂载点列出剩余空间和使用率">
  &nbsp;
  <img src="./docs/images/approval.png" width="68%" alt="安装 Docker 前的敏感操作确认框，展示目标主机、影响和安装脚本">
</p>

| 执行方式 | 何时需要确认 |
| --- | --- |
| 默认 | 清单内的只读检查可直接运行。安装、下载、删除、提权、修改服务和未识别命令需要逐次确认。取消后不会下发该任务。 |
| 完全授权 | 勾选助手输入框上方的 **完全授权**，后续 AI 任务可直接执行，包括修改和删除数据。仅限当前 SSH 连接，取消勾选、断开连接或更改模型及接口后失效。服务器仍会检查账号权限。 |

> [!IMPORTANT]
> **接入模型后，助手会自动向所配置的模型服务发送 AI 任务的命令和输出**，以便分析结果并继续下一步。普通终端内容可通过“添加终端内容”手动放进输入框。请避免让模型接触口令、私钥、令牌和业务数据。处理敏感主机时建议使用本地规则或可信的本机模型，并保留逐次确认。

详细说明见[使用指南](./docs/guide.md)，涵盖主机导入、文件传输限制、软件源备份、防火墙规则、授权范围和本机数据存储。

## 从源码运行

Windows x64 开发环境使用 Node.js 22.20、npm 和 Git for Windows。项目基于 Electron、React、TypeScript、Vite、xterm.js 和 ssh2。

```powershell
npm ci
npm start
```

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 浏览器预览与主机资料管理，实际 SSH 会话和模型调用在桌面端运行 |
| `npm run build` | TypeScript 类型检查和前端构建 |
| `npm test` | 脚本、SSH / SFTP、监控、端口和助手逻辑测试 |
| `npm run test:ui` | 构建后，使用本机模拟 SSH 服务和模型接口测试桌面交互 |
| `npm run test:profiles` | 构建后，使用 Edge 和 Electron 测试主机资料导出与导入 |
| `npm run package` | 生成 `release/Lantern-SSH/` 目录版和 `release/installer/` 下的 NSIS 安装包 |

## 反馈问题

提交 Issue 时，请附上客户端版本、Windows 版本、远端系统、复现步骤和预期结果。提供日志或截图前，请遮盖主机地址、用户名、凭据及业务信息。
