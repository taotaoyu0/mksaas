# Orca Worktree 工作流与排障记录

> 记录 2026-12-10 在本机（Windows，TAOTAO）排查 `orca` 命令无法识别、并跑通 Orca worktree + Agent 工作流的全过程。命令与输出均为本机实测，配套背景见 `docs/ORCA.md`。

## 1. 截图里的问题

在 Windows PowerShell 5.1 中执行：

```powershell
orca repo list --json
```

报错：

```
orca : 无法将“orca”项识别为 cmdlet、函数、脚本文件或可运行程序的名称。请检查名称的拼写，
如果包括路径，再确保路径正确，然后再试一次。
+ CategoryInfo : ObjectNotFound: (orca:String) [], CommandNotFoundException
+ FullyQualifiedErrorId : CommandNotFoundException
```

### 1.1 根因

**不是没装 Orca，而是当前终端拿不到 Orca CLI 所在目录的 PATH。**

本机实测环境：

- CLI 程序本体：`%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe`（存在，`Test-Path` 为 `True`）
- 转发脚本（shim）：`C:\Users\22727\.local\bin\orca.cmd`
- 用户级 PATH 中已包含 `C:\Users\22727\.local\bin` 和 `%LOCALAPPDATA%\Programs\orca\resources\bin`

截图中的窗口是在 PATH 写入之前打开的，进程环境块是启动时的旧快照，所以即便注册表已改，这个窗口里仍然解析不到 `orca`。Electron 类应用升级后，终端会话若未重启，也会出现同样的陈旧 PATH。

### 1.2 先定位，再修复

不要只看当前进程的 `$env:Path`，它只能证明本进程的启动快照。依次核对注册表值、类型和 exe 是否存在：

```powershell
# 注册表用户 PATH 实际值
(Get-ItemProperty -Path 'HKCU:\Environment' -Name Path).Path

# 值类型必须是 ExpandString（保留 %VAR% 展开，避免截断）
(Get-Item 'HKCU:\Environment').GetValueKind('Path')

# CLI 是否存在
Test-Path "$env:LOCALAPPDATA\Programs\orca\resources\bin\orca.exe"
```

用注册表值重建一份环境，区分「PATH 没写进去」和「窗口陈旧」：

```powershell
$machine = (Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment' -Name Path).Path
$user    = (Get-ItemProperty -Path 'HKCU:\Environment' -Name Path).Path
$env:Path = "$machine;$user"
Get-Command orca
```

如果重建后能解析到 `orca.exe`，说明 PATH 本身没问题，是旧窗口的快照陈旧。

### 1.3 修复步骤

**方式 A：新开终端（首选）**

关掉当前 PowerShell 窗口，重新打开一个，再执行 `orca repo list --json`。新窗口会从注册表拿到最新 PATH。

**方式 B：补写用户级 PATH（若确实缺失）**

用 `ExpandString` 写入，保留原有 `%VAR%` 展开能力，避免截断：

```powershell
$dir = "$env:LOCALAPPDATA\Programs\orca\resources\bin"
$raw = (Get-ItemProperty -Path 'HKCU:\Environment' -Name Path).Path.TrimEnd(';')
if ($raw -split ';' -notcontains $dir) {
  Set-ItemProperty -Path 'HKCU:\Environment' -Name Path -Value ($raw + ';' + $dir) -Type ExpandString
}
```

写入后同样需要新开窗口生效。

**方式 C：保留旧窗口不重启——放转发脚本**

在本来就在 PATH 里的 `C:\Users\22727\.local\bin\` 下放 `orca.cmd`：

```bat
@echo off
rem Orca CLI shim.
"%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe" %*
exit /b %ERRORLEVEL%
```

这样旧窗口也能先命中 shim 再转发到 exe。

### 1.4 修复结果（实测）

当前环境下：

```powershell
Get-Command orca
# Name      : orca.cmd
# Source    : C:\Users\22727\.local\bin\orca.cmd

orca repo list --json
```

`repo list` 成功返回注册在 Orca 里的仓库，本机实测共 3 个，其中包含本仓库：

| 仓库路径 | 远程 |
| --- | --- |
| `C:/Users/22727/orca/projects/1` | `github.com/taotaoyu0/wheat-straw-art-platform` |
| `C:/Users/22727/orca/projects/2` | 无远程 |
| `C:/Users/22727/mksaas` | `github.com/omegacc91/mksaas` |

### 1.5 已知噪音与注意事项

- 调用时可能打印一行 `crashpad ... TransactNamedPipe: 有更多数据可用 (0xEA)`，那是 Electron 日志噪音，不影响命令执行。
- `.local\bin` 在 PATH 中排在 `resources\bin` 之前，shim 会先命中，转发行为与直连一致。
- `orchestration send` / `reply` 的消息体含换行时应直接调用 `orca.exe`，cmd 重解析可能截断文本（Orca 自带的 `orca.cmd` 正是因此拒绝转发这两个子命令）。

## 2. Worktree 工作流

### 2.1 概念

Orca 管理的每个 worktree 本质上就是标准的 `git worktree`：独立目录、独立分支、与主工作树互不干扰。适合让 Agent 在隔离分支上跑改动，不污染当前 checkout。

### 2.2 查看现有 worktree

```powershell
orca worktree list                 # Orca 管理的 worktree
orca worktree list --json           # 机器可读 JSON
orca worktree show <selector>      # 单个 worktree 详情
orca worktree current               # 当前目录所属的 worktree
orca worktree ps                   # 跨 worktree 的编排摘要
```

也可用原生 Git 交叉核对：

```powershell
git worktree list
```

本机实测：`mksaas` 主工作树在 `main`（`8f3c561`）。下文创建/删除流程均已在该仓库真实跑通。

### 2.3 创建 worktree

在本仓库实测（不启动 Agent，纯验证检出流程）：

```powershell
orca worktree create `
  --repo path:C:/Users/22727/mksaas `
  --name cli-test-worktree `
  --branch test/cli-worktree-check `
  --base-branch main `
  --no-parent --json
```

创建成功后，`git worktree list` 可见：

```
C:/Users/22727/mksaas                                   8f3c561 [main]
C:/Users/22727/orca/workspaces/mksaas/cli-test-worktree 8f3c561 [test/cli-worktree-check]
```

新 worktree 落在 `C:/Users/22727/orca/workspaces/mksaas/<name>`，与主工作树同 commit、独立分支。

常用参数（`orca worktree create --help` 实测）：

| 参数 | 作用 |
| --- | --- |
| `--repo <selector>` | 仓库选择器，支持 `id:<id>`、`name:<name>`、`path:<path>`；省略则按当前目录推断 |
| `--name <name>` | worktree 在 Orca 里的显示名 |
| `--branch <name>` | Git 分支名；不传则用带默认前缀的分支名（重名加数字后缀） |
| `--base-branch <ref>` | 从哪个 ref 切出；省略用仓库默认基线 |
| `--agent <id>` | 启动一个已知 TUI/CLI Agent，落在 chat 或 terminal 形态 |
| `--prompt <text>` | 发给 Agent 的初始任务文案 |
| `--model <id>` / `--effort <level>` | 指定模型与推理强度 |
| `--surface chat\|terminal` | 以聊天或终端形态启动，覆盖默认设置 |
| `--activate` | 在 Orca 界面里切到该 worktree；不加则静默创建 |
| `--no-parent` | 强制不记录与当前上下文的父子血缘 |
| `--issue <n>` / `--pr <n>` / `--linear-issue <url>` | 关联 GitHub issue、PR 或 Linear 事项 |
| `--setup run\|skip\|inherit` | 仓库 setup hook 策略 |
| `--json` | 输出机器可读 JSON |

关键点：

- `--name` 是显示名，`--branch` 才是 Git 分支名，两者不要混用。
- `--agent` 直接带起 Agent；`--activate` 才会在界面里切过去。
- 省略 `--repo` 时，Orca 从当前 Orca 终端或当前目录推断仓库。
- 为既有 worktree 重新拉起一个 Agent，用 `orca agent launch`，而不是再 `create`。

### 2.4 删除 worktree

```powershell
orca worktree rm --worktree "name:cli-test-worktree" --delete-branch --json
```

实测返回：

```json
{ "removed": true, "branchDeleted": true, "branchDeleteOutcome": "deleted" }
```

`rm` 会从 Orca 移除对应的 Git worktree 或文件夹工作区条目；`--delete-branch` 在分支可证明已并入基线后删除临时分支，未合并的改动会被保留。删除后 `git worktree list` 只剩主工作树，目录与临时分支均无残留。

## 3. 下发给 Agent 的需求文案结构

`--prompt` 里要把范围写死，避免 Agent 停下来反问。可复用下面的结构：

1. **功能描述**：一句话说清解决什么缺口。
2. **接口契约**：路径、方法、入参、返回、状态码、幂等性。
3. **约束**：复用哪些现有函数、能否加依赖、错误码走哪套 i18n、安全要求。
4. **验收标准**：测试怎么跑、必须覆盖哪些用例、哪些既有行为不能变。
5. **参考文件**：具体到文件路径。
6. **测试要求**：先读代码再写测试，测试随实现提交。

## 4. 注意事项与已知坑

- **未提交改动不会自动保住**：worktree 中的内容若未 commit / push，遇到 Orca 升级重启、workspace 清理或被手动删除，分支与目录可能一并消失。重要产出要及时提交或推送。
- **范围有歧义时 Agent 会停下提问**：Agent 提问状态为 `waiting`，问题只能在实际界面作答；此时用 `orca agent send` 发消息会被排队在当前回合之后。下发 prompt 时要么把范围写死，要么人盯着界面操作。
- **丢失启动回复后重试**：带上错误里的 `--retry-launch <operationId>`，在同目录同主机重发，不要当作全新启动；未带 `--agent` 且超时/掉线时，先查 `orca worktree ps --json` 或用 `--retry-request <id>` 接续。

## 5. 常用命令速查

```powershell
orca status                      # app / runtime / graph 是否就绪
orca repo list                   # 注册在 Orca 的仓库
orca worktree list               # Orca 管理的 worktree
orca worktree create ...         # 新建 worktree（可带 Agent）
orca worktree rm <selector>      # 删除 worktree
orca agent installed             # 本机可用 Agent CLI 及其 --agent ID
orca agent list                  # 打开的 Agent、chat、终端
orca agent read --id <session>   # 读取 Agent 发言
orca terminal list               # 终端句柄与预览
```

收尾流程：在 worktree 里跑测试 → 提交 → 建 PR → 合并后删除 worktree。
