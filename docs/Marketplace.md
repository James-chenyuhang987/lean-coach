# Lean Coach · Debug

在 VS Code 的 Lean 报错上点 **Coach：为什么错？**。面板会显示出错的指令和本机 Lean 验证过的候选改法。

## 开始使用

安装官方 Lean 4 扩展，打开受信任且能正常编译的本地 Lake 项目。当前版本支持 Lean 4.30.0，需要 elan、项目依赖和 lake-manifest.json。

在 .lean 文件中试试这段代码。最后一行故意把零放在了错误的一侧。

```lean
import Mathlib.Data.Nat.Basic
example (a : Nat) : a + 0 = a := by
  rw [Nat.zero_add]
```

1. 在最后一行打开 Coach，比较规则要找的项和目标。
2. 展开 **为什么会报错？** 查看本地解释。模型服务可选。
3. 对于可安全定位的单行候选，点 **应用修改** 写回编辑器，支持撤销。整条证明以复查结果为准。
4. 想自己验证其他写法时，展开 **试一步**。工程师模式可查看候选实验记录。

![Debug 检查与应用修改](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/Debug%E7%A4%BA%E4%BE%8B.png)

## 我的学习记忆

点面板右上方 **我的**，或运行 **Lean Coach：我的学习记忆**。点击思维导图中的知识点或错误可查看近期记录和部分针对性练习。数字表示已确认修复次数与诊断次数。可切换通俗解释、对照、历史关联和推荐改法的显示方式。

当前工作区默认记录学习记忆。统计范围为近 30 天内最新 300 条，只保存错误分类、指令类别、时间、修复状态和去重标识。可暂停、忘记或清空。评估日志单独管理，可通过 leanCoach.logging.enabled 关闭。

## 版本与更新

在「我的」顶部核对版本。扩展 ID 为 `james-chenyuhang987.lean-coach`。从商店安装时通常自动更新，手动安装 VSIX 后请检查扩展菜单的 Auto Update。使用 `lean-coach-local` 旧预览包的用户请先禁用旧包，再换装新版。旧预览包的工作区记忆和模型密钥不会自动迁移。

![使用示例数据展示的学习记忆](https://raw.githubusercontent.com/James-chenyuhang987/lean-coach/main/docs/%E5%AD%A6%E4%B9%A0%E8%AE%B0%E5%BF%86%E7%A4%BA%E4%BE%8B.png)

## 可选 AI 解释

默认本地诊断。只有主动请求 AI 时，才会发送附近代码、当前目标和报错。启用对应偏好时还可包含候选改法与同类错误的统计摘要。模型回答仅供参考。请先确认配置的服务适合处理当前项目的代码。
