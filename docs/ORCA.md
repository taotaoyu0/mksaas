# Orca 本机部署与工作流记录

> 本文件是一次真实对话的整理稿，记录 2026-12-10 在本机（Windows，TAOTAO）核对 Orca 的 git / agent CLI 能力、修复 CLI 不在 PATH、以及跑通 worktree + Agent 工作流的全过程。命令与输出均为实测，不是文档抄录。

## 1. 结论速览

| 问题 | 结论 |
| --- | --- |
| Orca 自带 git 吗 | 不自带，`resources` 下没有 `git.exe`，全程调用系统 Git |
| 系统 Git | `C:\Program Files\Git\cmd\git.exe`，2.56.1 |
| Orca 自己的 CLI | 有，`%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe`（配套 `orca.cmd`） |
| 接入的外部 Agent CLI | 5 个：trae、pi、qwen-code、copilot、dsh |
| Claude Code / Codex | 未安装，PATH 里查不到，Orca 也列不出来 |

Orca 的版本在本次对话期间从 `1.4.293` 自动升到了 `1.4.302`。

## 2. 安装位置与目录

```
C:\Users\22727\AppData\Local\Programs\orca\            # 程序本体（Orca.exe，Electron）
C:\Users\22727\AppData\Local\Programs\orca\resources\bin\
    orca.exe                  # CLI 原生启动器
    orca.cmd                  # 批处理包装（orchestration send/reply 会被拒绝，需直用 exe）
    orca-agent-hook.exe
    orca-sidecar.exe
    orca-terminal-host.exe
    orca-administrator-restart.exe
C:\Users\22727\AppData\Roaming\orca\                   # 运行时、profile、会话库
```

判断依据：`resources` 全目录搜不到 `git*.exe`，而 `git --version` 走的是系统安装。

## 3. CLI 能力范围（`orca --help` 实测）

命令分组覆盖：`open` / `serve` / `status`、`repo`、`project`、`worktree`、`file`、`terminal`、`agent`、`orchestration`、`tab`（浏览器自动化）、`computer`（桌面操作）、`plugin`、`skills`、`automations`、`account`、`slack` / `gmail` / `calendar` / `docs` / `sheets` 等。

与 git 直接相关的：

- `orca worktree create|list|show|rm|ps|set`：每个 worktree 就是标准 `git worktree`
- `orca repo set-base-ref`、`orca repo search-refs`
- `orca file diff`、`orca file open-changed --mode diff`

## 4. 踩坑：`orca` 不是命令

在 PowerShell 5.1 里执行 `orca repo list --json` 报：

```
orca : 无法将“orca”项识别为 cmdlet、函数、脚本文件或可运行程序的名称。
+ CategoryInfo : ObjectNotFound: (orca:String) [], CommandNotFoundException
```

原因不是没装，是 `resources\bin` 不在 PATH 里。修复方式：追加到用户级 PATH，用 `ExpandString` 写入以保留原有的 `%VAR%` 展开能力，避免截断：

```powershell
$dir = "$env:LOCALAPPDATA\Programs\orca\resources\bin"
$raw = (Get-ItemProperty -Path 'HKCU:\Environment' -Name Path).Path.TrimEnd(';')
if ($raw -split ';' -notcontains $dir) {
  Set-ItemProperty -Path 'HKCU:\Environment' -Name Path -Value ($raw + ';' + $dir) -Type ExpandString
}
```

注意：已打开的终端不会刷新，必须新开窗口。每次调用都会打印一行 `crashpad ... TransactNamedPipe: 有更多数据可用 (0xEA)`，那是 Electron 的日志噪音，不影响命令执行。

### 4.1 改完 PATH 仍然报 CommandNotFoundException

现象：PATH 已经写进去了，同一个窗口（哪怕是新开的一个 PowerShell 5.1）再次执行 `orca repo list --json`，依旧 `ObjectNotFound: (orca:String) []`。

第一步，读注册表确认到底写没写进去——不要读当前进程的 `$env:Path`，那只能证明这个进程的启动快照：

```powershell
(Get-ItemProperty -Path 'HKCU:\Environment' -Name Path).Path
(Get-Item 'HKCU:\Environment').GetValueKind('Path')                # 应为 ExpandString
Test-Path "$env:LOCALAPPDATA\Programs\orca\resources\bin\orca.exe"  # 应为 True
```

第二步，用注册表值重建一份环境，区分「没写进去」和「窗口陈旧」：

```powershell
$machine = (Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment' -Name Path).Path
$user    = (Get-ItemProperty -Path 'HKCU:\Environment' -Name Path).Path
$env:Path = "$machine;$user"
Get-Command orca     # 能解析到 orca.exe，说明 PATH 本身没问题
```

本次实测：注册表值正确、类型 `ExpandString`、长度 306、`orca.exe` 存在，重建后解析到 `C:\Users\22727\AppData\Local\Programs\orca\resources\bin\orca.exe`。**判定为窗口里的旧快照，不是 PATH 写错。**

根治办法不需要关窗口：往一个本来就在 PATH 里的目录放转发脚本，`C:\Users\22727\.local\bin\orca.cmd`

```bat
@echo off
"%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe" %*
exit /b %ERRORLEVEL%
```

用修改前的旧 PATH 实测：`Get-Command orca` → `orca.cmd`，`orca repo list` 正常列出三个仓库。

两个副作用要知道：

- `.local\bin` 在 PATH 里排在 `resources\bin` 之前，shim 会先命中，转发行为与直连一致
- `orchestration send` / `reply` 的消息体含换行时仍应直接调用 `orca.exe`，cmd 重解析会截断（Orca 自带的 `orca.cmd` 就是因为这个才拒绝转发这两个子命令）

## 5. worktree + Agent 工作流实操

目标仓库是 `wheat-straw-art-platform`（Node + Express + EJS，无 build step），GitHub 远程 `taotaoyu0/wheat-straw-art-platform`。

Worktree 的本质与截图描述一致：单独目录、独立分支、互不干扰。

```powershell
orca worktree create `
  --repo id:<repoId> `
  --name pwd-reset `
  --branch feat/password-reset `
  --base-branch main `
  --agent qwen-code `
  --prompt "<需求文案>" `
  --activate --json
```

关键点：

- `--name` 是 worktree 显示名，`--branch` 才是 Git 分支名，不传就带默认前缀
- `--agent` 直接带起一个 agent，落在 Orca 设置的 Chat 或 CLI 形态；本次是 structured chat
- `--activate` 才会在界面里切过去，不加就静默创建
- `--prompt` 里必须把功能描述、接口、约束、验收标准、参考文件、测试要求写全，否则 agent 会停下来反问

### 需求文案的结构（可复用模板）

1. **功能描述**：一句话说清解决什么缺口
2. **接口契约**：路径、方法、入参、返回、状态码、幂等性
3. **约束**：复用哪些现有函数、能否加依赖、错误码走哪套 i18n、安全要求
4. **验收标准**：测试怎么跑、必须覆盖哪些用例、哪些既有行为不能变
5. **参考文件**：具体到文件路径
6. **测试要求**：先读代码再写测试，测试随实现提交

### 本次任务：密码找回

`src/services/accounts.js` 只有 `register` / `login`，没有找回入口，是真实缺口。下发的规格包括：

- `POST /api/v1/accounts/password-reset/request`：未知邮箱也返回 200，避免账号枚举；演示环境用 `devCode` 返回验证码
- `POST /api/v1/accounts/password-reset/confirm`：验证码一次性、10 分钟过期、错 3 次作废；成功后让该用户所有 session 失效
- 复用 `scrypt` 参数、`normaliseEmail`、`throttle` 限流、`checkCsrf`
- `account.errors.*` 六个语言文件补齐
- 测试覆盖：成功重置、验证码错误、过期、未知邮箱不泄露、旧 session 失效、限流 429

## 6. 踩坑：worktree 会消失

第一次创建成功（分支 `feat/password-reset`，路径 `C:\Users\22727\orca\workspaces\1\pwd-reset`），约一小时后核查发现：

- `orca worktree list` 里已经没有该 worktree
- `git worktree list` 只剩 `main`
- `feat/password-reset` 分支一并消失，目录被清空

同期 Orca 从 `1.4.293` 升到 `1.4.302` 并重启。是手动删除、升级清理还是 `workspace cleanup` 规则触发，无法从现有日志判定。**结论：worktree 里没提交的改动不会自动保住，重要产出要及时 commit 或 push。**

## 7. 交互卡点

qwen-code 读完代码后调用了 `ask_user_question`，问了范围问题（只做 API，还是连顶栏面板一起做），状态变成 `waiting`。

- 这个问题只能在实际界面里作答，CLI 读不到选项内容，`orca agent read` 只返回提问文本，`pending: true`
- 此时用 `orca agent send` 发消息，会返回 `queued behind its current turn`，要等那一轮结束才会被读到

**结论：下发的 prompt 里如果范围有歧义，agent 一定会停下来问，等于白等。要么把范围写死，要么人盯着界面点。**

## 8. 常用命令速查

```powershell
orca status                     # app / runtime / graph 是否就绪
orca agent installed            # 本机可用的 agent CLI 与其 --agent ID
orca worktree list              # Orca 管理的 worktree
orca agent list                 # 打开的 agent、chat、终端
orca agent read --id <session>  # 读 agent 说了什么
orca terminal list              # 终端句柄与预览
orca file diff <path>           # 在界面里开 diff 标签
```

review 阶段靠 `file diff` / `open-changed` 看改动、在行上写批注回传；收尾是 worktree 里跑测试 → 提交 → 建 PR → 合并后删 worktree。