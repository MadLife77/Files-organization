# README 配图素材来源与授权

本目录中的截图（`docs/screenshots/*.png`）是程序实际运行界面。
界面缩略图内容使用 **CC0（公共领域）** 授权的素材，来源与授权信息如下。

---

## 素材来源

所有素材通过 [Openverse](https://openverse.org) 检索，原始托管于
[StockSnap.io](https://stocksnap.io)，授权为 **CC0 1.0 Universal（公共领域贡献）**。

| 编号 | 原始标题 | 作者 | 授权 | 原始页面 | 分辨率 |
| --- | --- | --- | --- | --- | --- |
| cand_01 | Top Workspace | Top Down Tech | CC0 1.0 | https://stocksnap.io/photo/top-workspace-MY9TVNEESX | 6016 × 4016 |
| cand_02 | Workspace Office | Top Down Tech | CC0 1.0 | https://stocksnap.io/photo/workspace-office-QJFP4CM7G3 | 6016 × 4016 |
| cand_03 | Finance Flatlay | Artsy Crafty | CC0 1.0 | https://stocksnap.io/photo/finance-flatlay-LPD3QR7VQG | 5834 × 3894 |
| cand_07 | Top Workspace | Design by Matt | CC0 1.0 | https://stocksnap.io/photo/top-workspace-NY0SW7KPUR | 6000 × 4000 |

授权说明：**CC0 1.0 Universal** —— 著作权人放弃全部权利，作品进入公共领域，
可自由复制、修改、分发，**无需署名**，无商业使用限制。
授权全文：https://creativecommons.org/publicdomain/zero/1.0/

> 以上为留存追溯信息。CC0 不要求署名，本项目在此自愿记录来源以示尊重。

---

## 筛选过程

检索 → 下载候选 → **量化风格筛选** → 裁切为相册缩略图 → 界面截图。

风格量化指标（缩放到 200px 后计算）：

| 指标 | 要求 | 说明 |
| --- | --- | --- |
| 平均饱和度 | < 0.30 | 越低越柔和 |
| 高饱和像素占比 | < 6% | 避免刺眼色块 |
| 平均亮度 | > 0.45 | 偏明亮，不压抑 |
| 亮度标准差 | < 0.30 | 对比不过于强烈 |

**候选筛选结果**

| 候选 | 亮度 | 饱和度 | 高饱和占比 | 判定 |
| --- | --- | --- | --- | --- |
| cand_00 | 0.545 | 0.387 | 47.2% | ✗ 拒绝（色块过饱和） |
| cand_01 | 0.634 | 0.067 | 0.3% | ✓ 通过 |
| cand_02 | 0.777 | 0.036 | 0.4% | ✓ 通过（留白 20.4%） |
| cand_03 | 0.803 | 0.109 | 4.5% | ✓ 通过（留白 66.2%） |
| cand_06 | 0.439 | 0.483 | 59.4% | ✗ 拒绝（色块过饱和） |
| cand_07 | 0.603 | 0.069 | 0.5% | ✓ 通过 |

4 张通过的素材被裁切成 4:3 / 3:4 / 1:1 三种比例，并统一降低饱和度与对比度，
生成界面中显示的相册缩略图。

---

## 最终截图风格校验

| 截图 | 平均亮度 | 平均饱和度 | 高饱和像素占比 | 留白占比 |
| --- | --- | --- | --- | --- |
| 01-landing.png | 0.964 | 0.024 | 1.3% | 96.0% |
| 02-scanning.png | 0.877 | 0.039 | 0.4% | 68.1% |
| 03-timeline.png | 0.837 | 0.031 | 0.2% | 53.6% |
| 04-filter.png | 0.847 | 0.038 | 1.0% | 55.7% |
| 05-all-photos.png | 0.846 | 0.038 | 1.1% | 56.4% |

全部满足：低饱和、无大面积高饱和色块、留白充足、层次清晰。
