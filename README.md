# Megatron Loss Comparison

Megatron Loss Comparison 是一个轻量级 Web 应用，用于展示和对比 Megatron-LM 训练日志中产生的 loss 曲线。它主要用于检查 LLM 模型在不同硬件平台上的训练数值行为是否对齐，例如对比 CUDA A100 与其他加速器后端上的训练输出。

应用会解析 Megatron-LM 风格的 stdout 日志，提取每个 iteration 中的数值字段，例如 `lm loss`，并按训练 step 绘制曲线。当加载两个日志时，应用会按匹配的 iteration 对齐数据，帮助判断训练精度是否一致。

## 启动应用

在仓库根目录运行：

```bash
python3 -m http.server 8000
```

然后打开：

```text
http://127.0.0.1:8000/app/
```

也可以点击 **Load bundled logs** 直接加载仓库中自带的示例日志。

## 加载日志

有两种方式可以打开日志文件：

- 使用 **Baseline log** 和 **Test log** 文件选择按钮。
- 将日志文件直接拖入网页。

拖拽文件的分配规则：

- 第一个拖入的文件会作为 baseline log。
- 第二个拖入的文件会作为 test log。
- 当 baseline 和 test 都已加载后，再拖入新文件会替换 test log。
- 一次拖入多个文件时，会按文件顺序依次处理。

## 主要功能

- **单日志查看**：只加载一个日志时，可以查看该日志的指标曲线。
- **双日志对比**：加载 baseline 和 test 日志后，可以对比匹配 step 上的训练曲线。
- **指标选择**：可以选择公共数值字段，例如 `lm loss`、`learning rate` 或 `grad norm`。
- **图例重命名**：可以直接编辑 baseline 和 test 的图例名称。
- **重叠 step 范围**：当两个日志的 step 范围不同时，plot 会使用两者的重叠范围。
- **缩放**：在主 plot 上拖拽可以同时缩放主 plot 和误差副 plot；点击 **Reset zoom** 恢复完整视图。
- **指定 step 范围统计**：输入 start/end step 后，只在该闭区间内计算误差统计。
- **误差摘要**：显示 matched points、mean error、mean absolute error 和 mean relative error。
- **误差副图**：下方副 plot 可选择显示 Error 或 mean relative error 曲线，其中 Error 为 `base - test`。
- **Hover 读数**：鼠标移动到 plot 区域时，会显示同步竖线，并在右上角显示最近 step 上每条曲线的数值。

## 仓库结构

```text
app/   静态 Web 应用文件
example-logs/  示例 Megatron-LM stdout 日志
```
