# Lean Coach 的产品取舍

**核心任务**　用户在自己的 Lean 文件里卡住时，先知道这一步错在哪里，再选择一个有本机证据的动作。改完以后，能用另一道短题检查自己是否理解。

## 哪些产品值得借鉴

依据公开说明和源码做功能对照。这里没有做用户访谈、速度排行或插件间的同题准确率测试。

| 用户要做的事 | 已有产品的长处 | Lean Coach 的取舍 |
| --- | --- | --- |
| 读懂光标处的证明状态 | [官方 Lean 4 InfoView](https://github.com/leanprover/vscode-lean4/blob/master/vscode-lean4/manual/manual.md) 能看目标、预期类型、诊断和固定位置的状态 | 保留官方扩展。Coach 默认只比较这次冲突的两项，把完整状态留在 InfoView。明确区分能完成当前目标和还要继续证明。 |
| 快速看懂红线 | [LeanWeaver](https://marketplace.visualstudio.com/items?itemName=fiersity.leanweaver) 已提供悬停、本地规则和中文解释 | 借鉴就地解释。按快捷键打开快速修复，主动选择才运行实验，避免鼠标经过时启动额外 Lean 进程或累计错题。 |
| 查找引理 | [Loogle Lean](https://marketplace.visualstudio.com/items?itemName=ShreyasSrinivas.loogle-lean) 将搜索放在编辑器和命令面板 | 借鉴短路径。已知目标时优先尝试当前环境的规则和局部条件。要按类型搜全库，仍建议用专门的搜索工具。 |
| 比较能用的策略 | [Lean Copilot](https://github.com/lean-dojo/LeanCopilot/blob/main/README.md) 能建议多条策略、检索前提和搜索证明 | 默认只给一条。另有可完成当前目标的写法时，最多展示两条，带入试写区，不自动写回。保留原有候选预算。 |
| 用自然语言提问 | [Lean Chat](https://marketplace.visualstudio.com/items?itemName=hoskinson-ml.lean-chat-vscode) 支持对话生成定义，[Lean Scribe](https://marketplace.visualstudio.com/items?itemName=oliverdressler.lean-scribe) 支持模板化提示和文件上下文 | 沿用主动请求 AI。用户允许历史关联时，只参考同类错误的统计摘要。默认无需模型，模型回答没有本机验证标记。 |
| 记住下次怎么判断 | [Natural Number Game 的改写关](https://github.com/leanprover-community/NNG4/blob/main/Game/Levels/Tutorial/L02rw.lean) 和 [Lean Game](https://github.com/leanprover-community/lean4game) 按证明步骤提供提示 | 从自己的报错转到一题同类变式。选错只提示判断线索，允许重试。题库由 Lean 在开发和发布时检查，作答时直接在面板判断。 |
| 复用材料 | 截图里的 [Lean Snippet](https://marketplace.visualstudio.com/items?itemName=IceyWu.LeanSnippet) 侧栏管理多语言片段和日志 | 属于交互参考。历史复用问题分类和练习，避免把项目源码收藏为片段。 |

## 为什么这个组合有价值

以 `a + 0 = a` 中错误的 `rw [Nat.zero_add]` 为例。直接推荐 `rfl` 可以解决这一题，却可能让用户继续混淆左右。Coach 优先展示经过验证的 `rw [Nat.add_zero]`，明确指出零在右边。若本机也接受 `rfl`，才在折叠区说明按定义计算的解法。随后把练习换成 `0 + n = n`，让用户自己做一次相反的判断。

![用示例数据展开备选写法和针对性练习](Debug练习示例.png)

再看 `x ∈ s ∪ t` 与 `x ∈ s ∩ t`。前者只需选一边，后者要两份证据。它们在思维导图仍归入集合成员，但新记录会区分这两种判断，重复提醒和练习分别匹配。旧记录只保留当时的分类，无法追溯细分情形。

**值得持续投入的优势** 是把实际冲突、本机检查、中文理由和同类复习连在一起。离线中文解释、候选生成、证明检查分别已有优秀实现。扩大差异的关键是每次修复能否帮用户做出下一个判断。

## 怎么验证

- 版本 0.6.3 的 56 个教材代表场景中，46 个可一步完成当前目标，8 个需要后续证明，2 个只做命令诊断。20 个场景有第二种完成写法，其中 5 个还有第三种。25 条备选都放回完整示例复编。样本按已支持场景构造，不能换算成任意项目的成功率。
- 52 道二选一变式覆盖 44 个分类键及 8 个细分情形。发布检查要求正确选项能完成证明，干扰项不能完成证明。未分类问题跳过练习。答题不写入学习记忆，也不计作一次真实修复。
- 下一轮优先用同一批新例比较「只给修复」和「修复后换题」的独立完成率，再决定是否增加变式。另记录首次解释等待时间和错误推荐次数。当前未收集这些用户数据，修复次数不能当作掌握度。
- 0.6.3 只支持 Lean 4.30.0。0.7.0 已增加跨版本适配，详见项目说明。本机首次加载项目有等待成本。若用户只需快速释义，悬停工具更轻便。若目标是找冷门引理或自动完成长证明，专用检索和证明搜索更合适。
