# Orca 功能开发 SOP（本机实测版）

> 骨架来自一份豆包生成的笔记截图（水印「AI生成可能有误 注意核实」）。本文件按同一骨架补全，
> 并把截图里说错、说漏的地方改掉。核验方式：2026-12-10 在本机（Windows，TAOTAO）对
> `orca.exe` 逐条跑 `--help` 与只读命令；Orca IDE 版本 `1.4.302`，`runtime.state: ready`、`graph.state: ready`。
> 标注约定：**实测** = 本机跑过并贴了输出；**语法** = 来自 `--help`，未实际执行；**外部文档** = 来自 orca-app.dev，本机未装未验。

## 0. 先分清两个 Orca（截图把两者混在一份笔记里）

| 名字 | 是什么 | 本机状态 |
| --- | --- | --- |
| Orca IDE | 多 worktree + Agent 的开发台，CLI 在 `%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe` | **实测**已装 1.4.302，runtime ready |
| orca-app.dev | 跨平台图形 App runtime，C + WASM，跟 IDE 毫无关系 | **未安装**，见第二部分 |

两者 CLI 都叫 `orca`，PATH 里只能命中一个。**实测**：用 IDE 的 `orca.exe` 跑 orca-app.dev 的命令——

```text
orca sdk-path   → Unknown command: sdk-path
orca version    → Unknown command: version
```

所以先确认你在用哪一个，否则后面全是白折腾。

## 一、用 Orca IDE 做一个功能点（worktree + Agent）

### 截图逐条核验

| 截图说法 | 结论 |
| --- | --- |
| GUI：仓库列表点「+新建 worktree」，分支名 `feat/xxx功能` | 界面操作，CLI 侧无法核验；分支命名建议改 ASCII（见 2.4） |
| CLI：`orca worktree create` | ✅ 正确，但裸命令不够，至少要 `--name/--branch/--base-branch` |
| 本质：`git worktree`，单独目录、独立分支、互不干扰 | ✅ 正确，**实测**目录在 `C:/Users/22727/orca/workspaces/<repo>/<name>` |
| 打开这个 worktree，启动 agent | ⚠️ 不必「打开」，`orca agent launch --worktree <selector>` 可后台起；`--activate`/`--focus` 才会切走你的界面 |
| 需求文案带上功能描述、输入输出、验收标准、参考文件、测试要求 | ✅ 正确，缺一条「范围写死」，否则 agent 停下来反问（**实测**踩过） |
| 在 diff 视图看改动，在行上写批注，批量回传给 agent | ⚠️ 看改动有 CLI（`file diff`）；**行上批注是界面人工操作，CLI 没有对应命令**，回传走 `orchestration send --body-file` |
| Design Mode：截图点选页面元素发给 agent 改 UI | ⚠️ 界面功能；CLI 侧只能**读**用户未发送的 tab 批注（`tab annotations`） |
| 提交代码，创建 PR；Orca 可以联动 GitHub 看合并状态 | ⚠️ GitHub 能力在 app 侧，**CLI 没有 `orca github` 命令组**（**实测** `Unknown command: github`）；本机也没有 `gh` |
| 完成后清理：删除 worktree | ✅ 正确，`orca worktree rm`，但 `--delete-branch` 有合并证明才删 |
| 一句话：每个功能点开一个独立「AI 工地」 | ✅ 成立，前提是第 5 步真的 commit/push 了（见 6.3 丢工地的实测） |

### 1. 准备（截图缺的第 1 步）

```powershell
orca --version                       # 实测 1.4.302
orca status --json                   # app.running / runtime.state / graph.state / appVersion
orca repo list --json                # 拿仓库 id、path、remote
orca agent installed --json          # 本机可起的 agent 及其 --agent ID
git fetch --all --prune              # 基线要新
```

**实测**本机可用 agent（`agent installed --json`）：`trae`、`pi`、`qwen-code`（`default: true`）、`copilot`、`dsh`。
**实测**本仓库注册信息：

```text
id:   ffdfe015-ea64-427d-baec-3d41605327b8
path: C:/Users/22727/mksaas
remote: github.com/omegacc91/mksaas
```

需要改默认基线时：`orca repo set-base-ref --repo id:<repoId> --ref origin/main --json`（**语法**）。
`orca` 命令识别不到（`CommandNotFoundException`）的排障见 `docs/worktree.md` §1——多数是终端 PATH 快照陈旧，不是没装。

### 2. 新建 worktree（功能分支）

GUI：仓库列表点「+ 新建 worktree」，填分支名。
CLI（一条命令把目录、分支、agent、需求一起下发）：

```powershell
orca worktree create `
  --repo id:ffdfe015-ea64-427d-baec-3d41605327b8 `
  --name pwd-reset `
  --branch feat/password-reset `
  --base-branch main `
  --agent qwen-code `
  --prompt "<需求文案>" `
  --json
```

**实测**（本仓库跑通，不带 agent 的纯检出验证）：

```text
C:/Users/22727/mksaas                                     8f3c561 [main]
C:/Users/22727/orca/workspaces/mksaas/cli-test-worktree  8f3c561 [test/cli-worktree-check]
```

#### 2.1 参数要点（`worktree create --help` 实测）

| 参数 | 作用 / 注意 |
| --- | --- |
| `--name` | Orca 里的显示名，**不是** Git 分支名 |
| `--branch` | Git 分支名；不传则用「配置前缀 + 默认名」，重名加数字后缀 → 想严格叫 `feat/xxx` 必须显式传 |
| `--base-branch` | 从哪个 ref 切出；省略用仓库默认基线 |
| `--agent` / `--prompt` | 建好就起 agent 并下发首任务；`result.launch.outcome.kind` 告诉你是 chat（`structured`）还是 terminal，`outcome.handle` 是后续寻址句柄 |
| `--surface chat\|terminal` | 本次强制形态，覆盖用户设置 |
| `--model` / `--effort` | 指定模型与推理强度；`--effort` 必须配 `--model` |
| `--activate` | 会把界面切过去，只在人要求时用；`--agent` 单独用是后台创建 |
| `--no-parent` | 只影响 Orca 血缘，**不决定 Git base** |
| `--setup run\|skip\|inherit` | 仓库 setup hook 策略 |
| `--reference <url>` | 挂 issue/PR 链接；不要和 legacy `--pr/--issue` 混用 |

#### 2.2 独立功能分支的正确基线

`--no-parent` 不等于「从 main 切」。规则是：独立工作要么省略 `--base-branch` 用仓库默认基线，要么显式传默认基线；
**不要**基于当前 feature 分支切，除非你明确要做 stacked 分支。

`--base-branch` 可以传远端跟踪 ref。**实测**（本仓库）：

```powershell
orca worktree create --repo id:ffdfe015-ea64-427d-baec-3d41605327b8 `
  --name base-ref-probe --branch chore/base-ref-probe --base-branch origin/main --no-parent --json
# → baseRef: refs/remotes/origin/main, head: 8f3c561（不是本地 main 的 bcbb131）
```

可选的 ref 先用 `orca repo search-refs --repo id:<repoId> --query main --limit 10` 列出来（**实测**返回 `main` 与 `origin/main`）。

**本仓库的具体陷阱**：本地 `main` = `bcbb131`，`origin/main` = `8f3c561`，本地多一个**推不上去**的提交（见 5.3 的 403）。
从本地 `main` 切功能分支，那个提交会被一起带进 PR diff。功能分支一律 `--base-branch origin/main`。

#### 2.3 给已存在的 worktree 补一个 agent

```powershell
orca agent launch --agent qwen-code --worktree name:pwd-reset --prompt "<需求文案>" --json
```

`--worktree` 省略时按当前目录所属 workspace 推断；`--focus` 只在人要看时加（**语法**）。

多行长 prompt 不要用 cmd 传 `--prompt`（换行和引号会被截，和本机 `git commit -m` 同一个坑）。稳妥做法：
先不带 prompt 起 agent，再把需求文案写进文件，用第 4 步的 `orchestration send --body-file` 发过去。

#### 2.4 分支命名

截图写 `feat/xxx功能`。Git 允许中文分支名，但它会进 URL、进 CI 脚本、进 `git log --format`，跨 shell 时转义风险不划算。
建议 ASCII：`feat/password-reset`，中文名放 worktree 的 `--name`（显示名）里。

#### 2.5 建完自查

```powershell
orca worktree show --worktree name:pwd-reset --json
git worktree list
```

### 3. 启动 Agent，下发功能需求

需求文案六段式（沿用实测模板，第七条是本机踩坑后补的）：

1. **功能描述**：一句话说清补哪个缺口。
2. **接口契约**：路径、方法、入参、返回、状态码、幂等性。
3. **约束**：复用哪些现有模块、能不能加依赖、错误码走哪套 i18n、安全要求。
4. **验收标准**：测试怎么跑、必须覆盖哪些用例、哪些既有行为不能变。
5. **参考文件**：具体到文件路径。
6. **测试要求**：先读代码再写测试，测试随实现提交。
7. **范围写死**：API-only 还是连 UI 一起做，一句话讲清楚。

示例（针对本仓库；**注意**：`/auth/forgot-password`、`/auth/reset-password` 在 `src/routes.ts:28-29` 已存在，
下面只是格式示范，别当成待补缺口）：

```text
实现【邮箱验证码二次校验】功能，仅做 server action + 单测，不动 UI 组件。
接口：verifyOtpCode({ email, code }) → { ok: boolean, reason?: 'expired' | 'invalid' | 'throttled' }。
约束：复用 src/lib 现有 session/邮箱规范化函数；不新增依赖；错误文案走 next-intl 现有 namespace；
      验证码一次性、10 分钟过期、错 3 次作废；未知邮箱也返回 200 防枚举。
验收：pnpm lint 通过；覆盖成功、过期、错误、限流、旧 session 失效五类用例；
      现有 /auth/forgot-password 流程行为不得变化。
参考：src/routes.ts、src/components/settings/security/reset-password-card.tsx、src/mail/templates/forgot-password.tsx。
测试：先读上述文件再写测试，测试与实现同一提交。
```

跟进进度（**语法**，命令与语义来自 `--help` 与本机 guide）：

```powershell
orca agent list --json                     # 拿 orcaSessionId、kind(chat|terminal)、state
orca agent read orca_session_id:<id> --json  # 读它说了什么；state=working 表示这轮还没完
orca agent show <id> --json                # 它在哪个 workspace / pane
```

**实测坑（本机记录在 `docs/ORCA.md` §7）**：范围有歧义时 agent 会调 `ask_user_question` 停下来，状态 `waiting`，
CLI 只拿得到提问文本、拿不到选项，**只能在界面点**。`agent send` 此时会 `queued behind its current turn`。
所以第 7 条不是可选项。

### 4. 迭代修改

看改动：

```powershell
orca file diff src/app/foo.tsx                 # 开该文件的 diff 标签，默认 unstaged
orca file diff --path package.json --staged     # 看已暂存
orca file open-changed --mode diff              # 一次把所有改动文件开成 diff 标签
```

`--focus` 才会把用户视角切过去，agent 默认不要加（**实测** `--help`）。

**截图说的「在行上写批注，批量回传给 agent」——拆成两半**：

- 行上批注：Orca 界面 diff 视图里的人工操作，**CLI 没有对应命令**（本机命令组清单里没有 review-comment 一类）。
- 批量回传：把批注汇总写进文件，再用邮件式接口发给那个 agent。Windows 上 `orchestration send`/`reply`
  必须走 `orca.exe`——**实测**本机 `where orca` 的第一命中是 `resources\bin\orca.cmd`，而 Orca 自带的这个包装脚本
  会拒绝转发这两个子命令（cmd.exe 传不好多行正文）。

**shell 写法差异（粘错就报 ParserError，实测踩过）**：PowerShell 里以引号路径开头执行必须加调用运算符 `&`，
否则报 `表达式或语句中包含意外的标记` / `ParserError: UnexpectedToken`；cmd.exe 允许裸引号路径开头。

```powershell
# PowerShell：&  + 单引号路径，或直接用 Orca 导出的环境变量
& 'C:\Users\22727\AppData\Local\Programs\orca\resources\bin\orca.exe' `
  orchestration send --to orca_session_id:<id> --type question `
  --subject "pwd-reset 第2轮批注" --body-file .\review-notes.md --json

& $env:ORCA_CLI_COMMAND agent installed --json          # 同一可执行文件的简写
```

```bat
:: cmd.exe：裸引号路径可以直接跑
"C:\Users\22727\AppData\Local\Programs\orca\resources\bin\orca.exe" --version   :: 实测 1.4.302
```

上面两段实测通过。文档其余块写的是裸 `orca`，那是 cmd 写法；**在 PowerShell 里裸 `orca` 会命中 `orca.cmd`，
`worktree` / `agent` 一类正常，但 `orchestration send` 与 `reply` 会被拒**。

`--body-file` 从文件读正文，绕开 shell 引号与换行截断——多行正文不要塞 `--body`。

> 别把 `orca worktree set --worktree active --comment "..."` 当批注通道：那是 workspace 卡片上的状态行。
> 配套：`--workspace-status todo|in-progress|in-review|completed`、`--unread`/`--read`。

Design Mode（截图那条）：界面功能，CLI 侧的相邻能力只有读和驱动浏览器（**语法**）：

```powershell
orca tab annotations --page <pageId> --json   # 读用户在浏览器 tab 上还没发送的 note
orca snapshot                                  # 可访问性快照 + 元素 ref（@e1...），导航后要重拍
orca screenshot --format png                   # 视口截图
```

改完 UI 要证据时，用 `tab create --url http://localhost:3000/...` + `snapshot`/`screenshot`，比口头描述靠谱。

### 5. 验证、提交、出 PR

#### 5.1 跑验证（本仓库的真实口径）

```powershell
orca terminal create --worktree name:pwd-reset --command "pnpm exec biome check src/foo.ts" --json
orca terminal wait --terminal <handle> --for exit --timeout-ms 300000 --json
orca terminal read --terminal <handle> --json
```

本仓库没有测试 runner（**实测** `package.json` scripts 只有 `dev` / `build` / `lint` / `format`，依赖里也没有
vitest / jest / playwright / @testing-library）。可用与不可用的门禁，都是今天实测出来的：

| 命令 | 实测结论 |
| --- | --- |
| `pnpm exec biome check <改动文件>` | ✅ 可用。增量口径 |
| `pnpm exec biome check .` | ✅ 可用，但基线是 `Checked 392 files / Found 79 errors`（主工作树 `393 / 80`，多的那条在生成文件 `next-env.d.ts` 里）。要求「不新增」，不是「清零」 |
| `pnpm lint` | ⚠️ 它是 `biome check --write .`，会把那 79 处既有问题一起改掉，diff 直接爆成几百文件。**下发给 agent 的 prompt 里要明确禁止它** |
| `pnpm build` | ❌ **本机恒红**，与改动无关。`.env` 里 `DATABASE_URL=""`（空引号串），构建在 `collect page data` 阶段就抛 `DATABASE_URL environment variable is not set`，命中 `/api/auth/[...all]`、`/[locale]/dashboard`、`/docs/[[...slug]]`、`/blog/[...slug]` |
| `pnpm email` | ✅ 可用且值钱：`email dev --dir src/mail/templates --port 3333`，渲染邮件模板**不需要数据库**，是本地唯一能对 DB 无关改动出证据的入口 |

`.env` 是 gitignore 的，**新建 worktree 里没有它**（**实测** `if exist .env` 在新 worktree 为假，主工作树为真）。
需要跑东西就自己从主工作树复制一份过去——但注意上面那条：复制了也过不了 build，因为值是空的。
清理 worktree 时记得这份副本会跟着未跟踪内容一起被 `--force` 删掉（见 6.1）。

**实测**：`git version 2.56.1.windows.1`；Orca 不自带 git，全程用系统 Git。

#### 5.2 提交

```powershell
git add <显式路径>              # 不要 git add -A：仓库根有未跟踪的 pnpm-workspace.yaml，会被一起吸进去
git commit -F .\commit-msg.txt   # cmd.exe 下长 -m 多段会被截断，这是本机已知坑
git log --oneline origin/main..HEAD   # 提交数必须等于这个功能自己的提交数
```

最后那条是踩过才加的：基线选错（从本地 `main` 切）会让 PR 混进别人的提交（见 2.2）。

#### 5.3 出 PR

先确认你**有没有写权限**——本仓库实测是**没有**：

```powershell
git push --dry-run origin main
# remote: Permission to omegacc91/mksaas.git denied to taotaoyu0.
# fatal: ... The requested URL returned error: 403
```

`origin` 是别人的上游（`omegacc91/mksaas`，public，`forks_count: 11`，历史里收的都是 fork-PR），
本机 GitHub 身份是 `taotaoyu0`（`ssh -T git@github.com` → `Hi taotaoyu0!`）。所以走 fork：

```powershell
# 1) 建 fork：没有 gh CLI，只能 API。token 用 git credential fill 取，别回显
curl.exe -s -X POST https://api.github.com/repos/omegacc91/mksaas/forks -H "Authorization: Bearer <token>"
# 2) 挂 remote 并推分支（SSH 比 HTTPS 稳）
git remote add fork git@github.com:taotaoyu0/mksaas.git
git push -u fork feat/<功能>
git ls-remote --heads fork          # 回读，证明推上去的是哪个 SHA
```

推送回执里 GitHub 直接给链接：`https://github.com/taotaoyu0/mksaas/pull/new/<分支>`；
跨仓库 compare 用 `https://github.com/omegacc91/mksaas/compare/main...taotaoyu0:mksaas:<分支>?expand=1`。
**PR 本体要在浏览器提交**（本机无 `gh`），或者用 API 提交——那会通知上游维护者，属于对外动作，先取得同意。

PowerShell 喂 `git credential fill` 有坑：**实测** 数组管道和带 `` `n `` 的单串都报
`refusing to work with credential missing protocol field`，只有走 cmd 的文件重定向才通：

```powershell
Set-Content -Path $req -Encoding Ascii -Value @('protocol=https','host=github.com','')
$out = (cmd /c "git credential fill < ""$req"" 2>&1")   # password= 只用于内存，别打印
```

另一条实测：GitHub 联动确实存在，但在 app 侧——`orca status --json` 的 capabilities 里有
`github.canonical-details.v1`、`github.markPRReadyForReview`、`agent-session.pr-events.v1`；
CLI 侧**没有** `orca github` 命令组（**实测** `Unknown command: github`）。

PR 建好后把号挂回 workspace，方便后续追溯（**语法**）：

```powershell
orca worktree set --worktree name:pwd-reset --pr 128 --json
orca reference add https://github.com/omegacc91/mksaas/pull/128 --worktree name:pwd-reset --json
```

合并状态核查用 git 更直接：`git fetch --prune && git log origin/main..feat/password-reset`（空即已并入），
或 `git ls-remote --heads origin feat/password-reset`。

### 6. 完成后清理：删除 worktree

```powershell
orca worktree rm --worktree name:pwd-reset --delete-branch --json
```

**实测**返回：

```json
{ "removed": true, "branchDeleted": true, "branchDeleteOutcome": "deleted" }
```

#### 6.1 五条硬规则（`worktree rm --help` + 本机两次真实删除实测）

- `rm` **拒绝** `current`/`active`，必须给显式 selector；报错里会打印 `current` 当前解析到哪个 selector，照抄即可。
- `--delete-branch` 是「安全删」：Orca 要先证明分支已并入基线（recorded base / `origin/HEAD` / `HEAD`）才删。
  只推到自己 upstream、或无法证明已合并的分支会被**保留**（`branchDeleteOutcome: preserved`）。
- `--force` 丢弃未提交/未跟踪/未推送内容，且**不会**强制删分支。
- **有未跟踪内容时 `rm` 直接失败**，不是警告：实测一个里面躺着复制进去的 `.env` 和 `.next` 的 worktree，
  不带 `--force` 返回 `{"error":{"code":"runtime_error"}}`（`--json` 里不给原因），补 `--force` 才出
  `{"removed":true,"branchDeleted":true,"branchDeleteOutcome":"deleted"}`。所以「删不掉」先想未跟踪文件，
  别急着怀疑 Orca 坏了——也别忘了 `--force` 会把这些文件一起删掉，含密钥副本。
- 旧版 host 的返回里没有 `branchDeleted` 字段——缺字段不等于分支已删，要 `git branch --list` 复核。

收尾自查：`git worktree list` 只剩主工作树；`git branch --list 'feat/*'` 无残留。

#### 6.2 workspace 清理规则可能替你删

`orca workspace cleanup preview --json` 看规则现在会删什么、为什么保留；`run` 真跑（只在人要求时）；`report` 看历史。
规则本身在 Orca 设置里，这些命令不改规则（**语法**）。

#### 6.3 最重要的一条：未提交的改动不会自动保住

**实测**事故：第一次建的 `feat/password-reset` worktree（目录 `C:\Users\22727\orca\workspaces\1\pwd-reset`）约一小时后消失，
`orca worktree list` 无记录、`git worktree list` 只剩 `main`、分支一并没了。同期 Orca 从 1.4.293 升到 1.4.302 并重启。
无法判定是手动删、升级清理还是 cleanup 规则触发。**结论：agent 一有产出就 commit，越早 push 越安全。**

### 7. 一句话与速查

> 每个功能点一个独立「AI 工地」，agent 在里面干活——成立，但工地没有自动备份，产出必须落到 commit/push。

```powershell
orca status --json                                   # 环境是否就绪
orca repo list --json                                # 仓库 id / path / remote
orca agent installed --json                          # 可起的 agent ID
orca worktree create --name n --branch feat/x --base-branch main --agent qwen-code --prompt "..." --json
orca worktree list --json / current / show / ps      # 查
orca agent launch --agent qwen-code --worktree name:n --prompt "..." --json
orca agent list --json / read <id> / show <id>       # 读 agent
orca file diff <path> / open-changed --mode diff     # 看改动
orca orchestration send --to <handle|orca_session_id:id> --body-file f.md --json
orca terminal create/wait/read                       # 跑验证
orca worktree set --worktree active --pr 128         # 挂 PR
orca worktree rm --worktree name:n --delete-branch --json
```

Windows 补充：每次调用可能打印一行 `crashpad ... TransactNamedPipe: 有更多数据可用 (0xEA)`，Electron 噪音，忽略。

---

## 二、orca-app.dev（跨平台图形 App runtime，C + WASM）

> ⚠️ 与第一部分**不是同一个产品**，本机**未安装、未验证**。以下全部来自外部文档
> （docs.orca-app.dev 的 Installation / Quick Start 与 github.com/orca-app/orca），照抄其命令，未在本机跑过。
> 平台支持 Windows 10+ / macOS 14+；官方支持语言 C（Odin、Zig 及任何能编到 WASM 并绑定 SDK 的语言）。

### 1. 准备 SDK

从 <https://github.com/orca-app/orca/releases/latest> 下载对应包并解压：

```bash
# Windows
tar -xzf orca-windows.tar.gz
# Apple Silicon
tar -xzf orca-mac-arm64.tar.gz
# Intel Mac
tar -xzf orca-mac-x64.tar.gz
```

把解压出的 `orca` 目录加入 PATH（macOS 是 `Orca.app/Contents/MacOS/orca`），然后验证：

```bash
orca version
```

SDK 路径与库位置：

```bash
ORCA_DIR=$(orca sdk-path)
# 核心库      $ORCA_DIR/bin
# C 运行库    $ORCA_DIR/orca-libc
# 头文件      $ORCA_DIR/src, $ORCA_DIR/src/ext
```

**本机冲突提醒（实测过 IDE 侧）**：这个可执行文件也叫 `orca`，与 Orca IDE 的 `orca.exe` 同名。
在这台机器上装之前，先决定 PATH 顺序，或全程用绝对路径调用，否则两边互相遮蔽、命令会报 `Unknown command`。

### 2. 写功能点

```c
#include <orca.h>

ORCA_EXPORT void oc_on_init(void) {
  oc_window_set_title(OC_STR8("clock"));
  oc_window_set_size((oc_vec2){ .x = 400, .y = 400 });
}

ORCA_EXPORT void oc_on_resize(u32 width, u32 height) { /* 处理窗口尺寸变化 */ }

ORCA_EXPORT void oc_on_frame_refresh(void) {
  oc_canvas_context_select(context);   // 设为当前 canvas
  // ... 往 canvas 命令缓冲追加绘制
  oc_canvas_render(renderer, context, surface);
  oc_canvas_present(renderer, surface);
}
```

### 3. 编译成 WASM

```bash
ORCA_DIR=$(orca sdk-path)

wasmFlags=(--target=wasm32 \
  -mbulk-memory \
  -g -O2 \
  -Wl,--no-entry \
  -Wl,--export-dynamic \
  --sysroot "$ORCA_DIR"/orca-libc \
  -I "$ORCA_DIR"/src \
  -I "$ORCA_DIR"/src/ext)

clang "${wasmFlags[@]}" -L "$ORCA_DIR"/bin -lorca_wasm -o module.wasm src/main.c
```

### 4. 打包与运行

```bash
orca bundle --name Breakout --icon icon.png --resource-dir data module.wasm
orca run Breakout.orca
```

要原生可执行文件就在 bundle 时加 `--standalone`（macOS 出 `.app`，Windows 出带 `.exe` 的文件夹）。
官方文档在 standalone 一节里重复贴了同一条命令，`--standalone` 需自行补上——**这是外部文档的排版问题，不是本机实测结论**。

### 5. 从 sample 起步

`samples/` 下有 `breakout`、`clock`、`triangle`、`fluid`、`ui`，可直接当模板：

```bash
cd samples/breakout
build.bat        # Windows
./build.sh       # macOS
orca run breakout.orca
```

### 6. 想套用第一部分的工地流程？

可以：orca-app.dev 也是个 Git 仓库，同样能 `orca worktree create --repo ... --agent ...` 起隔离工地改 C 代码。
差别在验收——图形 App 的窗口渲染 agent 无法在无头环境里自查。原生窗口不属于 IDE 内置浏览器，
`orca screenshot`（浏览器视口）截不到它；要证据得走桌面控制侧的 `orca computer get-app-state` /
`orca computer list-windows`（**语法**，见 `orca computer --help`），或者人工看。
在这台机器上，第一优先是先解决两个 `orca` 的命名冲突。

---

## 来源

- 本机实测：`orca status/repo list/agent installed/… --help`、`git --version`、`gh --version`（2026-12-10）。
- 同机历史记录：`docs/ORCA.md`（IDE 安装与 PATH 排障、worktree 消失事故）、`docs/worktree.md`（create/rm 实测输出）。
- 外部文档（未在本机验证）：<https://docs.orca-app.dev/install/>、<https://docs.orca-app.dev/QuickStart/>、<https://github.com/orca-app/orca>。
