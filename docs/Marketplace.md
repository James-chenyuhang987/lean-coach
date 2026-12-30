# Lean Coach · Debug

**English / 简体中文**　Lean Coach 默认跟随 VS Code。点击诊断面板右上角的 **EN**，选择 **English**。点 **中** 可切回简体中文。也可以在侧栏展开 **设置**，选择 **切换语言**。切换后保留试写和学习记忆，代码和 Lean 原始报错保持原样。

## English quick start

1. Open a trusted local Lake project with the Lean 4 extension, the project's Lean toolchain and its dependencies installed.
2. Hold **Cmd** on macOS or **Ctrl** on Windows and Linux and click **✨** at the end of an error line. You can also use **Quick Fix → Lean Coach: Diagnose Error**.
3. Open **Why did this fail?** for a local explanation. When Lean verifies a fix, review the change and select **Apply fix** if available. Use **Find a lemma** to search by name or purpose, such as `commutative addition`.
4. **Ask AI to explain** is optional. Only an explicit request sends nearby code, the goal and the error to your configured model. Depending on your preferences, it may also include a suggested fix and counts of similar errors.

To read working code, choose **Beginner mode (preview)** in the Lean Coach sidebar. Move the cursor to a statement for a plain-language explanation, then click a part to select it in the editor. Use the arrows to step through tactics, including multiple steps on one line, or click the filename to choose a proof. In **Code Reasoning**, switch between Changes, Before and After to inspect the goals and hypotheses returned by Lean. Select a hypothesis under Before to look it up locally.

Click **💡 Lean Kernel** or Cmd/Ctrl-click the 💡 on the first line of a proof. Expand the stages to compare the required type, the proof term from local Lean and its inferred type. Click a listed declaration to look it up. If the term is unavailable, the panel still explains the process.

**Loogle Search** ranks results by your goal and available hypotheses. Expand a result to try a step, or compare several steps without editing the proof. The sliders button opens the hypotheses and search options. Type to filter locally or press Enter to run a compatible local Loogle executable. Standard library only is on by default. Turn it off to include an installed Mathlib. The first index build can take several minutes and over 10 GB of memory.

Under **Settings → Auto Update**, choose the VS Code default or hourly checks for stable Lean Coach updates. **Check for Updates** shows the version running in this window. Reload when ready to use an installed update.

To switch languages, click **EN** or **中** in the panel, or run **Lean Coach: Switch Language**. Set `leanCoach.language` to `en`, `zh-CN` or `auto` (default). Command Palette titles follow the VS Code display language.

<details>
<summary>English Debug panel</summary>

![A rewrite checked by Lean](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/Debug-English.png)

</details>

## 打开诊断面板

按住 **⌘**（Windows / Linux 用 **Ctrl**）点击报错行末的 **✨**，打开 Lean Coach。输入时图标会暂时收起，同一行只显示一次。

![初学者模式下证明首行的灯泡与报错行末的闪光图标](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/Inline-actions.png)

如果关闭了 VS Code 的内嵌提示，把光标放在红线上，按 **⌘.**（Windows / Linux 用 **Ctrl+.**），选 **Lean Coach：诊断报错**。

点击 VS Code 左侧活动栏的 **积木图标**，或打开 Lean 文件后点击编辑器右上角的同款图标。也可以从命令面板运行 **Lean Coach：打开侧栏**。

- **当前文件** 列出报错，点击一条即可定位并分析。也可以选择 **诊断光标所在行**。
- **Debug 模式** 显示短解释和本机 Lean 验证过的改法。**工程师模式** 显示各次实验、耗时和剩余目标。
- **我的学习记忆** 打开思维导图。**历史诊断** 可以按问题、指令或修复状态搜索当前工作区近 30 天的记录，选择一条查看详情。历史只保存摘要，无法还原原始代码。
- 展开 **设置** 可以管理自动更新、检查当前版本、配置 AI 解释与模型，或调整插件的检查上限、超时和日志。

## 跟着光标读 Lean

在侧栏选择 **初学者模式（预览）**，打开本地 Lean 文件。正确的证明也能读。编辑器会标出当前行和正在讲解的片段。点面板里的文件名可以切换证明，点右侧箭头可以逐步前后移动，自动跳过注释和空行。遇到 `apply f; exact p` 这样的一行两步，箭头会依次停在两条指令上。拖动刻度或用左右方向键切换视角。关闭阅读面板后回到原来的诊断模式。

- **Code Reasoning** 默认打开。先读整句的含义，再点一段讲解选中对应代码。本机 Lean 返回执行前后的状态后，「变化」会标出改动。比如执行 `rw [eq] at known` 后，条件 `known` 从 `a = c` 变成 `b = c`，目标仍是 `b = c`。切到「执行前」或「执行后」可以查看目标和条件。点「执行前」当前目标下带下划线的条件，可在 Loogle Search 中按名称做本地查询。
- **Lean Kernel** 在每个识别到的外层证明首行末尾显示一盏 💡。按住 **⌘**（Windows / Linux 用 **Ctrl**）点击灯泡，查看整篇证明如何交给内核检查。也可直接单击面板顶部的 **💡 Lean Kernel** 查看光标所在的证明，关闭编辑器内嵌提示时同样可用。嵌套证明和分支共用这一盏灯。展开三个阶段，可以查看声明要求的类型、本机 Lean 生成的证明项和推断出的类型。例如，已知 `f : P → Q` 和 `p : P` 时，`apply f; exact p` 可生成证明项 `f p`，类型是 `Q`。点击列出的声明可以查用法。证明或依赖中含有 `sorry`、声明报错或无法读取证明项时，面板会提示原因。
- **Loogle Search** 打开光标处的引理推荐。初学者模式中也可从侧栏点「查引理」进入。

讲解在本机生成。自定义语法和复杂组合可能只能解释一部分。无法读取 Lean 状态时只显示写法说明。

### 用 Loogle Search 找到能用的下一步

1. **看当前目标。** 把光标停在一条证明指令上，空搜索框会按执行这条指令之前的目标排序。点搜索框右上方的调节按钮，可查看已有条件、切换索引范围或打开查询示例。如果已知 `f : P → Q` 和 `p : P`，目标是 `Q`，可以尝试 `exact f p`。
2. **缩小范围。** 输入中文或英文用途、完整名称或简单模式会即时筛选本地结果。点击带箭头的目标可将 `x + 0 = x` 转为可编辑的 `⊢ ?x1 + 0 = ?x1`。按回车或点「查 Loogle」才会运行本机索引。试试 `"ne_of_lt", ⊢ _ ≠ _`。可用语法参考 [Loogle](https://loogle.lean-lang.org/)，插件仅接受常用的查询符号和名称。
3. **比较写法。** 点开一条结果，查看推荐理由、完整类型和可能缺少的条件。点「试一步」或批量比较至多三种写法。切换下拉框可对照 `rw [← eq]` 和 `rw [eq] at known`。前者改目标，后者改条件。Lean 会分别报告目标和条件的变化，已验证完成或推进的结果排在前面。需要时点击「复制」，试写不会改动文件。
4. **切换分支。** 光标移动时保留查询，重新评估目标和条件。验证只针对当时的步骤。切换位置或修改文件会清除旧验证结果。输入的检索词和光标附近代码都不会发送给在线搜索服务。

默认勾选「仅查标准库」。取消勾选后，如果项目有已编译的 Mathlib 就建立本机索引，否则仍查标准库。首次建索引可能需要几分钟和超过 10 GB 内存，可随时取消。后续复用扩展缓存。最多取前 50 条索引命中在本机排序。Loogle 中的声明不一定已被当前文件导入。

扩展优先使用机器设置 `leanCoach.loogle.executable` 指定的绝对路径，再使用随包提供的匹配版本或 PATH 中的 `loogle`。通用安装包需要自行提供与项目 Lean 工具链匹配的 [Loogle CLI](https://github.com/nomeata/loogle#running-locally)。缺少该命令时，局部推荐、内置词库与本机 Lean 类型核对和试写仍可独立使用。

## 开始使用

安装官方 Lean 4 扩展，打开受信任且能正常编译的本地 Lake 项目。插件使用项目的 `lean-toolchain`。请准备好 elan、对应版本的 Lean、`lake-manifest.json` 和本地依赖。首次加载需要编译匹配该工具链的检查模块。

在 .lean 文件中试试这段代码。最后一行故意把零放在了错误的一侧。

```lean
import Mathlib.Data.Nat.Basic
example (a : Nat) : a + 0 = a := by
  rw [Nat.zero_add]
```

1. 在最后一行打开 Coach，比较规则要找的项和目标。替换时，`−` 标出原写法，`+` 标出推荐写法。点击顶部文件名可回到报错行。
2. 展开 **为什么会报错？** 查看本地解释。模型服务可选。
3. 对于可安全定位的单行候选，点 **应用修改** 写回编辑器，支持撤销。整条证明以复查结果为准。
4. 有其他能完成当前目标的写法时，展开 **其他已验证写法**，点 **带入试一步**。它只会填入试写区。可以自行改写，再点 **用 Lean 检查**。
5. 展开 **针对性练习**，换个例子再判断一次。选错后有提示，可以重试。

![Debug 检查与应用修改](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/Debug%E7%A4%BA%E4%BE%8B.png)

### 红线标在下一行时

如果一行只写了 `apply`，下一行是 `apply inf_le_right`，Lean 可能把第二个 `apply` 当成引理名。在目标为 `x ⊓ y ≤ y ⊓ x` 的例子中，Coach 会尝试把上一行补成 `apply le_inf`。只有整条证明通过 Lean 复查后才提供一键修改，保留下一行和原有注释。

[查看 Debug 修复示例](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/Debug-apply.png) · [查看初学者面板和灯泡入口](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/Kernel-light.png)

## 查引理和看目标

- 在侧栏或命令面板选择 **查引理**，输入「加法交换律」、`square nonnegative` 或引理名。中英文都能搜索内置常用条目。没有打开诊断时可查用途，具体类型以项目为准。
- 在有 **试一步** 的诊断面板点击 **查引理**，结果还会考虑当前目标、局部条件和已经读取的引理。可输入索引以外的完整名称。选中后先查真实类型，再选一条指令交给本机 Lean。只在内存中尝试。
- 在推荐改法或通过的试写下展开 **目标变化图**，查看本次检查前后的目标、分支和新增条件。在「我的」关闭「优先显示对照」可隐藏图示。
- **工程师模式** 可按耗时查看本次候选实验。这里统计候选检查，不含项目启动、引入 Mathlib 或完整文件编译。超时和异常单独列出。

## 版本兼容

不再限定单一 Lean 版本。已用 Lean 4.0.0、4.8.0、4.19.0、4.25.0、4.30.0 和 4.37.1 分别验证目标读取、引理类型查询、正反例试写和修改后复查。旧版 API 提供的信息较少，可能无法确认整条声明完成或重放特殊改写配置。课程与 Mathlib 回归基线为 4.30.0。

其他版本也会按实际编译器尝试适配。在无法读取证明状态时，若 VS Code 已提供对应行的报错，可使用仅编辑器诊断模式，查看解释、使用学习记忆和按需请求 AI。该模式不标注验证通过，不提供试写和一键应用。Lean 3 需由能识别它的语言扩展提供报错，仅支持这种辅助模式。不会自动下载或切换用户的工具链。

## 前四章 Debug

按[《Lean 中的数学》中文版](https://www.leanprover.cn/math-in-lean-zh/)前四章的 16 节组织测试。

| 章节 | 常见问题 |
| --- | --- |
| 1 引言 | `#eval` 类型不合、`#check` 找不到名字、把数值当成证明 |
| 2 基础 | 改写、环和群、指数与对数、整除、上下界、距离 |
| 3 逻辑 | 全称与存在、否定、合取、等价方向、析取、收敛证明中的误差和下标 |
| 4 集合和函数 | 集合运算、像与原像、单射与满射、施罗德–伯恩斯坦证明中的分段函数与逆函数 |

例如已有 `ht : x ∈ t`，想证明 `x ∈ s ∪ t`，直接写 `exact ht` 时，Coach 会提示选择并集的分支，并在本机尝试 `right; assumption`。如上一步已执行，面板会提示保留它，继续处理剩余目标。

每节覆盖代表性错误。具体可用的改法取决于当前目标、假设和导入的模块。无法验证时只给排查提示。

## 我的学习记忆

点面板右上方 **我的**，或运行 **Lean Coach：我的学习记忆**。点击思维导图中的知识点或错误可查看近期记录和对应的二选一练习。未分类的报错不出题。数字表示已确认修复次数与诊断次数。可切换通俗解释、对照、历史关联和推荐改法的显示方式。

**错题复习** 优先展示到期的高频错因，次数相同时优先未确认修复的项目。作答后可以主动安排下次复习，间隔依次为 1、3、7、14 天。选「明天再练」可重新开始。再次遇到同类错误会重新排入。复习安排随对应记录过期或删除，暂停学习记忆后停止安排。

题库中的 53 道练习在发布前由 Lean 检查。作答在面板内完成，不保存答案，不计入真实诊断或修复次数。

当前工作区默认记录学习记忆。统计范围为近 30 天内最新 300 条，只保存错误分类（含细分情形）、指令类别、时间、修复状态、复习日期与阶段和去重标识。可暂停、忘记或清空。评估日志单独管理，可通过 leanCoach.logging.enabled 关闭。

## 版本与更新

在侧栏展开 **设置**，**检查更新** 旁显示当前窗口正在运行的版本。点击它可以立即检查，发现新版后可选择安装。安装完成后，点击 **重载窗口** 即可生效。也可以继续写证明，等下次打开窗口再使用新版。

**自动更新** 提供两种方式，设置项为 `leanCoach.autoUpdate`。

- **跟随 VS Code**（默认，`vscode`）。通过 **管理 VS Code 自动更新** 查看扩展详情页的 **Auto Update** 开关。商店安装默认开启，手动安装 VSIX 通常默认关闭。
- **每小时自动检查并安装**（`hourly`）。Lean Coach 激活后，额外每小时向 Visual Studio Marketplace 查询本扩展的正式版，仅发送扩展标识和查询参数。发现新版会交给 VS Code 安装，即使当前是手动安装的标准 VSIX。选择此项后，若想停止额外检查，请切回 **跟随 VS Code**。关闭 VS Code 全局自动检查或自动更新时，额外检查也会暂停。

每小时检查仅适用于本机标准版。远程窗口、开发和测试宿主、内置 Loogle 的专用包仅提供扩展详情页入口。

扩展 ID 为 `james-chenyuhang987.lean-coach`。使用 `lean-coach-local` 旧预览包的用户请先禁用旧包，再换装新版。旧预览包的工作区记忆和模型密钥不会自动迁移。

![使用示例数据展示的学习记忆](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/%E5%AD%A6%E4%B9%A0%E8%AE%B0%E5%BF%86%E7%A4%BA%E4%BE%8B.png)

## 可选 AI 解释

默认本地诊断。只有主动请求 AI 时，才会发送附近代码、当前目标和报错。启用对应偏好时还可包含候选改法与同类错误的统计摘要。再次遇到已确认修复的问题时，AI 会收到提示，优先说明如何判断。多次未确认修复时，提示它换角度解释最小差异。关闭历史关联后只解释本次。模型回答仅供参考。请先确认配置的服务适合处理当前项目的代码。
