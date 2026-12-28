# C02S01–C02S02 API 验收

实测时间：2026/12/28 19:46:30（Asia/Singapore）；Lean / Mathlib 4.30.0。

命名 API：37 / 37；类型/结构：6 / 6；章节工作流：13 / 13。

每个命名 API 验证：当前环境名称、真实隐式/类型类 binder、完整与部分应用类型、无 sorry 的完整使用、正向及指定左侧反向改写、无关目标拒绝，以及 rw/apply/exact 三种图在三层提示中的结构生成。按章节补测 Real、Nat、Ring、Group 等对应实例。本节自定义定理使用隔离夹具中的实际证明，不依赖课程未完成的 sorry。

图生成检查用测试专用 diagnosis 驱动渲染，不作为真实错误诊断命中；下表单独列出反向目标上实际运行规则管线的结果。healthy-reversed-goal 表示 Lean 本身接受该目标，不应制造错误。有限测试不代表所有学生错误都能诊断。

| API | 使用与图结构检查 | 反向目标的真实诊断 | 来源（每文件首次出现） | 章节条件与边界 |
| --- | --- | --- | --- | --- |
| `mul_comm` | 通过 | term.reversed_relation | S01_Calculating.lean:5<br>Solutions_S01_Calculating.lean:4 | 交换乘法结构；普通 Ring 或 Group 不保证乘法交换 |
| `mul_assoc` | 通过 | term.reversed_relation | S01_Calculating.lean:6<br>Solutions_S01_Calculating.lean:5<br>S02_Proving_Identities_in_Algebraic_Structures.lean:12<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:60 | 结合乘法结构；无需乘法交换 |
| `mul_add` | 通过 | term.reversed_relation | S01_Calculating.lean:71<br>S02_Proving_Identities_in_Algebraic_Structures.lean:15 | 分配律；本课程使用 Ring |
| `add_mul` | 通过 | term.reversed_relation | S01_Calculating.lean:71<br>S02_Proving_Identities_in_Algebraic_Structures.lean:16<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:18 | 分配律；本课程使用 Ring |
| `add_assoc` | 通过 | term.reversed_relation | S01_Calculating.lean:72<br>S02_Proving_Identities_in_Algebraic_Structures.lean:8<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:9 | 结合加法结构；AddGroup 不要求加法交换 |
| `two_mul` | 通过 | term.reversed_relation | S01_Calculating.lean:73 | 数值常量与分配结构；本课程使用 Ring |
| `pow_two` | 通过 | term.reversed_relation | S01_Calculating.lean:105 | 幺半群乘法；本课程使用 Ring |
| `mul_sub` | 通过 | term.reversed_relation | S01_Calculating.lean:106 | 带减法的分配结构；本课程使用 Ring |
| `add_sub` | 通过 | term.reversed_relation | S01_Calculating.lean:108 | 减法与负元结构 |
| `sub_sub` | 通过 | term.reversed_relation | S01_Calculating.lean:109 | 减法与加法交换结构；本课程使用 Ring |
| `add_zero` | 通过 | term.reversed_relation | S01_Calculating.lean:110 | 加法右单位元 |
| `sub_self` | 通过 | term.reversed_relation | Solutions_S01_Calculating.lean:31 | 减法结构；仅在本节配套解答出现 |
| `add_comm` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:9<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:27 | 加法交换结构；一般 AddGroup 不保证 |
| `zero_add` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:10 | 加法左单位元 |
| `neg_add_cancel` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:11<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:35 | 加法群 |
| `mul_one` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:13 | 乘法右单位元 |
| `one_mul` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:14<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:49 | 乘法左单位元 |
| `sub_eq_add_neg` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:92<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:43 | 带负元的减法结构 |
| `inv_mul_cancel` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:130<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:60 | 群；无需乘法交换 |
| `MyRing.add_zero` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:39<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:9 | Ring；引用当前命名空间中的已证明声明 |
| `MyRing.add_neg_cancel` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:41<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:9 | Ring |
| `MyRing.neg_add_cancel_left` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:51<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:12 | Ring |
| `MyRing.add_neg_cancel_right` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:55<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:8 | Ring |
| `MyRing.add_left_cancel` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:58<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:11 | Ring；需要相应的等式前提 |
| `MyRing.add_right_cancel` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:61<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:14 | Ring；需要相应的等式前提 |
| `MyRing.mul_zero` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:64 | Ring；无需乘法交换 |
| `MyRing.zero_mul` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:69<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:17 | Ring；无需乘法交换 |
| `MyRing.neg_eq_of_add_eq_zero` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:72<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:21 | Ring；需要和为零的前提 |
| `MyRing.eq_neg_of_add_eq_zero` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:75<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:24 | Ring；需要和为零的前提 |
| `MyRing.neg_zero` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:78<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:29 | Ring；类型由上下文或显式参数确定 |
| `MyRing.neg_neg` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:82<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:33 | Ring |
| `MyRing.self_sub` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:105<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:42 | Ring |
| `MyRing.one_add_one_eq_two` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:108<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:45 | Ring；类型由上下文或显式参数确定 |
| `MyRing.two_mul` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:111<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:48 | Ring |
| `MyGroup.mul_inv_cancel` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:134<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:58 | Group；无需乘法交换 |
| `MyGroup.mul_one` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:137<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:63 | Group |
| `MyGroup.mul_inv_rev` | 通过 | term.reversed_relation | S02_Proving_Identities_in_Algebraic_Structures.lean:140<br>Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean:66 | Group；不能假定乘法交换 |

章节条件不是 Mathlib 定理的最弱约束；实际签名以 Lean 读取结果为准。所有 API 的共同边界：名称与类型必须在学生当前环境成立，错误的前提、实例、参数或任意复杂改写不因存在于清单就自动得到诊断。

| 工作流 | 结果 | 覆盖用法 |
| --- | --- | --- |
| rw_explicit_partial | 通过 | rw、check |
| reverse_compound | 通过 | reverse_rw、compound_rw |
| local_hypothesis | 通过 | rw_at、exact |
| numbered_occurrence | 通过 | nth_rw |
| calc_chain | 通过 | calc |
| apply_premise | 通过 | apply |
| have_intermediate | 通过 | have |
| definitional_equality | 通过 | rfl |
| ring_generic | 通过 | ring |
| numeric_identity | 通过 | norm_num |
| direct_proof_term | 通过 | term_proof |
| namespace_resolution | 通过 | namespace、section_variable |
| symmetry_step | 通过 | symm |

原始结果、每项检查及真实签名见 course-c02-coverage.json。完整来源、使用环境和语法清单见 data/course-c02.json。
