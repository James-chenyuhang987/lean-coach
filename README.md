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

![使用示例数据展示的学习记忆](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/%E5%AD%A6%E4%B9%A0%E8%AE%B0%E5%BF%86%E7%A4%BA%E4%BE%8B.png)

## 可选 AI 解释

默认本地诊断。只有主动请求 AI 时，才会发送附近代码、当前目标和报错。启用对应偏好时还可包含候选改法与同类错误的统计摘要。再次遇到已确认修复的问题时，AI 会收到提示，优先说明如何判断。多次未确认修复时，提示它换角度解释最小差异。关闭历史关联后只解释本次。模型回答仅供参考。请先确认配置的服务适合处理当前项目的代码。

## 可选的本机 Loogle 预览包

使用已经按相同 Lean 工具链编译过的 Loogle 源码目录运行 `npm run package:loogle -- /path/to/loogle`，可追加其他版本的目录。每个目录需包含匹配的 `lean-toolchain`、`LICENSE` 和 `.lake/build/bin/loogle`。命令将当前平台的二进制与许可文件放进单独的本地 VSIX。常规打包流程保持跨平台。

## 本机体验

在 VS Code 扩展菜单选择 **从 VSIX 安装**，选择本地打包生成的 `output/lean-coach-版本号.vsix`。可在「我的」核对版本。[查看更新日志](CHANGELOG.md)

也可双击 [启动 Lean Coach.command](启动%20Lean%20Coach.command) 或运行 `npm start`，打开加载当前源码的扩展开发窗口。默认进入 [Debug.lean](playground/Debug.lean)，优先定位仍保持原写法的题。已经编辑的文件会保留。运行 `npm start -- --demo` 可打开综合示例。

[Debug 面板示例](docs/Debug示例.png) · [学习记忆思维导图示例](docs/学习记忆示例.png)（使用演示统计）

入口默认使用相邻的 `AI4Maths_副本/mathematics_in_lean`。课程目录移动后，可指定：

```sh
LEAN_COACH_PROJECT='/新的路径/mathematics_in_lean' npm start
```

本机入口要求已安装 Node.js、VS Code、官方 Lean 4 扩展，以及与课程项目匹配的 Lean / Mathlib 缓存。若提示缺少开发依赖，先在本项目运行 `npm ci`。入口不自动下载安装这些环境；首次分析加载 Lean / Mathlib 可能需要几十秒。

`playground/` 保存你的练习。启动入口按本机路径加载已有课程依赖，在练习目录中准备 `MIL.Common` 等课程模块。只准备环境可运行 `npm run start:prepare`。在插件源码窗口按 **F5** 也会先执行这一步。

## 前四章回归测试

- `npm run build && npm run test:extension -- --core` 使用独立的标准库项目验证 VS Code 红线、定位、试写、修改和整条证明复查。
- `npm run test:toolchain -- leanprover/lean4:v4.19.0 leanprover/lean4:v4.37.1` 在独立临时目录使用已安装的工具链。测试包括拒绝间接依赖 `sorry` 的写法。扩展宿主在繁忙机器上可用 `LEAN_COACH_TEST_TIMEOUT_MS=280000 npm run test:extension` 放宽测试窗口的等待时间。
- `npm run test:drills` 用 Lean 验证练习的正确选项能完成目标、干扰项不能完成目标。
- `npm run test:mil` 使用真实 Lean 和 Mathlib 检查 56 个场景，包含 2 个命令报错和 54 个证明。对仍有目标的建议补上后续步骤，对其他已验证写法也重新编译整份示例，排除占位证明。CI 使用 `tests/project` 运行。
- `npm run test:mil:book` 需要将 `LEAN_COACH_PROJECT` 指向已编译的配套课程项目。逐节检查原文件，再在内存中加入错误，核对插件能否诊断。第一章用正文，其余章节用解答文件。该测试不会改动教材。

## C02S01–C02S02 课程覆盖

v0.2.0 对这两节正文及配套解答中的 **37 个命名 API** 建立逐项验收：19 个全局引理、15 个 `MyRing` 定理、3 个 `MyGroup` 定理。包括交换、结合、分配、平方、减法、负元、消去、单位元和群逆元；`sub_self` 标记为配套解答中出现的 API。完整名称及出处在 `data/course-c02.json`。

真实 Lean 测试逐项检查名称解析、隐式与类型类参数、完整和部分应用类型、正反向改写、无关目标拒绝，以及 `rw` / `apply` / `exact` 的三层图结构。课程自定义定理在测试副本中真正证明，不使用 `sorry` 充当已验证前提。已有 API 名字通过显示检查后，图中会标出它对应的课程章节。

同时测试 `ℝ`、`ℕ`、`Ring`、`CommRing`、`AddGroup`、`Group`，以及 `rw` 的方向、局部假设、多规则、`nth_rw`、`calc`、`have`、`exact`、`apply`、`rfl`、`ring`、`norm_num`、直接证明项、`#check`、命名空间和章节变量。`calc` / `have` 按内部实际证明状态处理，规范化 tactic 只显示目标结构，不画成引理函数。

“API 已验收”覆盖测试中的名称和具体用法。完整使用、图结构和实际错误规则命中分开统计，见 `reports/course-c02-coverage.md`。遇到证据不足的写法时，Coach 会根据已取得的 Lean 报错提供排查步骤，可手动请求 AI 解释。

## 诊断范围

- `rw_failure`：方向、显式参数、指定出现位置、单位/消去与分配方向、分配及记号展开、运算顺序、左右结合、定义包装、简化器上下文和定义相等，共 14 条规则。
- `apply_exact_type_mismatch`：未补前提、关系方向、简化后的类型对齐、数值类型转换、严格关系弱化，共 5 条规则。
- `simp_unsolved_goals`：局部事实、默认简化规则、定义展开、代数规范化、线性算术、可判定命题、全称目标、合取结构，共 8 条规则。
- `induction_weak_hypothesis`：单参数或联合泛化、提前退回参数、更换归纳变量、两步归纳，共 5 条规则。
- `algebra_failure`：`rfl` / `ring` / `norm_num` 失败后的基本恒等式、数值、环、群和局部事实对照，共 5 条规则。

规则表示 **实验确认的修复方向**，不声称它是唯一根因。归纳候选必须让原声明通过且证明不依赖 `sorryAx`。正常的 `simp` 中间步骤不会仅因留下目标就被判为错误。

课程的代数、逻辑和归纳文件用于设计测试场景；现有练习中的 `sorry` 不被当作真实错误记录。复合 `rw` 定位其中真正失败的规则；`simp` 将未解决目标关联到实际分支，复杂配置、删除规则和无法安全重放的语法保守退出。首版不覆盖全部 tactic、复杂宏、多个改写位置、所有归纳形式或全部 Mathlib 引理。完整课程测试仍使用 Lean 4.30.0，工具链兼容性由独立的多版本测试覆盖。

## 数据与设置

实验在独立 Lean 服务的内存副本中运行；辅助模块及编译产物存放于 VS Code 的插件存储目录。仅点击「应用修改」时写入当前证明。不会修改 `lakefile` 或课程设置。

本地 `sessions.jsonl` 只记录时间、错误族、粗细签名及规则编号、最大提示层数、用时、图是否查看、卡点及证明完成状态，以及实验次数、超时、失败和提示降级次数。源码、候选代码和完整诊断不写入评估日志。命令面板提供 **查看本地日志** 和 **清理本地日志**。

| 设置 | 默认值 |
| --- | --- |
| `leanCoach.maxCandidates` | 8 |
| `leanCoach.candidateTimeoutMs` | 5000 毫秒 |
| `leanCoach.initializationTimeoutMs` | 60000 毫秒 |
| `leanCoach.editDebounceMs` | 400 毫秒 |
| `leanCoach.logging.enabled` | `true` |

每项目串行运行候选。超时、服务异常和旧版本结果不能触发诊断规则；文件或环境变化会取消或使缓存失效。

## 发布与更新

正式扩展 ID 为 `james-chenyuhang987.lean-coach`。旧包 `lean-coach-local.lean-coach` 使用不同的 ID，建议先禁用旧包再安装新版，避免重复注册命令。工作区记忆和密钥按扩展隔离，旧版数据不会自动迁移。

从扩展视图搜索 `@id:james-chenyuhang987.lean-coach` 安装。[VS Code 自动更新说明](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_extension-autoupdate)

在侧栏展开 **设置**，**检查更新** 旁显示当前窗口正在运行的版本。点击它可以立即检查，发现新版后可选择安装。安装完成后，点击 **重载窗口** 即可生效。也可以继续写证明，等下次打开窗口再使用新版。

**自动更新** 提供两种方式，设置项为 `leanCoach.autoUpdate`。

- **跟随 VS Code**（默认，`vscode`）。通过 **管理 VS Code 自动更新** 查看扩展详情页的 **Auto Update** 开关。商店安装默认开启，手动安装 VSIX 通常默认关闭。
- **每小时自动检查并安装**（`hourly`）。Lean Coach 激活后，额外每小时向 Visual Studio Marketplace 查询本扩展的正式版，仅发送扩展标识和查询参数。发现新版会交给 VS Code 安装，即使当前是手动安装的标准 VSIX。选择此项后，若想停止额外检查，请切回 **跟随 VS Code**。关闭 VS Code 全局自动检查或自动更新时，额外检查也会暂停。

每小时检查仅适用于本机标准版。远程窗口、开发和测试宿主、内置 Loogle 的专用包仅提供扩展详情页入口。

### 维护者发布流程

- 本仓库每次分支推送都会排队执行 [发布工作流](https://github.com/James-chenyuhang987/lean-coach/actions/workflows/publish.yml)。测试通过后，生成并校验 VSIX，创建 [GitHub Release](https://github.com/James-chenyuhang987/lean-coach/releases)，再用微软 Trusted Publishing 上传同一份 VSIX。仅提交 PR 或推送标签不会触发发布。推送开发分支也会面向所有用户发布，请留意仓库写入权限。
- `package.json` 指定基础版本。CI 在已有最高版本标签上自动递增补丁号，除非源码中指定了更高版本。只修改运行器中的版本，不回推自动提交。已发布过的最新提交重跑时复用相同的标签和安装包。
- 在本地运行 `npm run package:marketplace` 可测试并打包，不执行远程发布。若商店上传失败，先检查工作流日志及微软的受信任发布配置，再对最新工作流选择 **Re-run failed jobs**。策略绑定此仓库、`publish.yml` 和 `marketplace` 环境，无需保存 PAT。
- 新变更记录在 [更新日志](CHANGELOG.md) 顶部。依赖 Node.js 22 或更高版本。

## 开发与测试

```sh
npm ci
npm run check
npm test
npm run build
```

按 F5 可启动扩展开发窗口。真实 Lean 测试使用已有课程项目；可通过环境变量指定路径：

```sh
export LEAN_COACH_PROJECT='/absolute/path/to/mathematics_in_lean'
npm run test:lean
npm run test:course
npm run test:extension
npm run generate:samples
npm run benchmark
npm run package
```

若未设置 `LEAN_COACH_PROJECT`，本地脚本默认寻找工作区相邻的 `AI4Maths_副本/mathematics_in_lean`。Extension Host 测试默认使用 macOS 标准 VS Code 安装位置；其他位置可设置 `VSCODE_EXECUTABLE_PATH` 和 `VSCODE_EXTENSIONS_DIR`。测试会建立隔离工作区及用户配置，不修改原课程文件。

`test:lean` 检查全部规则与额外反例，再检查正常简化场景。`test:course` 检查两节全部命名 API、结构和完整工作流，并生成逐项报告。`generate:samples` 先验证四个正确证明，再分别制造失败并检查预期报错位置；这些样本始终标记为合成数据。`benchmark` 输出冷启动、暖状态检查、候选实验和端到端耗时，具体测量见 `reports/`。

Lean 元程序还有独立的 RPC 回归：在 `lean/` 执行 `lake build`，再执行 `python3 smoke.py "$LEAN_COACH_PROJECT"` 和 `python3 edge_cases.py "$LEAN_COACH_PROJECT"`。后者检查复合改写、实际应用类型、分支诊断和简化参数等边界；均在内存副本中运行。

汇总本地日志：

```sh
npm run summarize -- /absolute/path/to/sessions.jsonl
```

代码结构：`src/lean` 管理隔离服务与源位置映射，`lean/LeanCoachTools.lean` 提供真实元编程数据，`src/core` 实现规则、提示过滤及日志，`src/ui` 渲染界面，`rules/` 保存经过验证的 YAML 规则。

工程测试验证指定场景及流程。真实学生的诊断准确率和长期学习效果需要另外评估。

实测结果见 `reports/validation.md`。

## 产品设计

[Debug 与现有工具的对照、取舍和验证方法](docs/Debug产品对照.md)
