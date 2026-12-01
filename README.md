# 图片/视频整理 · Windows 桌面版

把 [pudone! 在线工具](https://pudone.com/zh/photo-organizer) 的整理能力完整搬到 Windows 桌面的程序：
**双击 `.exe` 即可运行，全部功能离线可用**。图片与视频的重复/相似/模糊/大文件检测都在本机完成；
删除的文件**直接进入系统回收站**（可还原）；文件读取、复制、删除等系统能力由 Rust 承担。

- **形态**：Rust（Tauri 2 + 系统 WebView2），单文件 exe，无需安装运行时（WebView2 为 Windows 10/11 自带）。
- **界面**：打包站点前端资源，离线加载；软件名称统一为「图片/视频整理」。
- **范围**：仅此一个工具。

> ### ⚠️ 本仓库不含 `frontend/`，也不含 `LICENSE` / `NOTICE`
>
> - 界面资源版权归 **pudone!** 所有，不随仓库分发；构建前先重建：
>
>   ```bash
>   node tools/rebuild_frontend.js --offline
>   ```
>
> - **版权与许可证类文件（`LICENSE`、`NOTICE`）保留在本地工作区，但不上传至 GitHub**
>   （已写入 `.gitignore` 并从 git 索引移除）。它们不参与构建。
>
> **本项目不跟随上游更新。** `tools/upstream-pin.json` 固定了经过验证的确切字节指纹；
> 上游改版或断网时用本地归档离线重建即可，不受上游变动影响。
> 详见 **[BUILD.md §2](BUILD.md#2-重建-frontendcopyrighted)** 与
> **[BUILD.md §2.3](BUILD.md#23-上游漂移与离线构建)**。

---

## 它做什么

| 视图 | 图片 | 视频 |
| --- | --- | --- |
| **精确重复** | 整文件 SHA-256 | 流式 SHA-256 |
| **相似** | 8×8 dHash 汉明聚类（阈值可调，默认 5） | —（相似视频已移除） |
| **模糊/低质** | 4 邻域拉普拉斯方差（默认阈值 100） | —（视频低质已移除） |
| **全部文件** | 按体积/时间/名称/尺寸排序 + Top20 体积条 | 同左，视频单独一条 Top20 |

另含：时间轴视图、五语言界面、筛选（文件名/体积/日期/扩展名）、单击勾选 / Shift 连选 /
拖拽框选、双击用系统默认应用打开、「保留这张删其余」一键操作、CSV 导出。

**安全删除**：点「删除所选」并确认后，文件直接移入 **Windows 回收站**，可随时还原；
不再额外占用磁盘副本，也没有备份批次需要管理。删除失败的文件会在顶部红色横幅列出路径，
不会静默丢失。

> 旧版本会在文件夹内建 `临时回收\<时间戳>\`（更早叫 `_pudone_backup`）存备份。
> 这两个目录名至今仍被扫描跳过，老备份不会混进扫描结果；需要时到文件夹里自行处理即可。

**性能**：哈希/感知哈希/清晰度/缩略图/EXIF 按「路径 + 体积 + 修改时间」缓存在 IndexedDB，
二次扫描只处理变更文件。

---

## 架构

| 层 | 归属 | 说明 |
| --- | --- | --- |
| 界面 / 视图 / 聚类 / 勾选逻辑 | 站点原 JS（WebView2 内运行） | 与在线版同一引擎、同一份代码 |
| 图片算法（SHA-256、dHash、拉普拉斯、缩略图） | 站点原 Worker（WebView2 内运行） | **刻意保留在前端**：Chromium 的重采样滤波与任何 Rust 图像库都有数值差异，移过去会让分组结果偏离在线版 |
| 视频封面 | **Rust**（`shellmedia.rs`） | Windows Shell（`IShellItemImageFactory` + `IPropertyStore`），与资源管理器同一套 API，**不需要 ffmpeg** |
| 视频分析 | **Rust**（`video.rs`） | 流式 SHA-256 做精确重复；宽/高/时长全部来自 Shell 属性，**不依赖任何外部解码器** |
| 文件系统 | **Rust**（`main.rs`，13 个 Tauri command） | 枚举/读/写/复制/移动/删除/建目录；删除走 `SHFileOperationW` 进回收站，字节**不经过 JS** |
| 桥接 | `frontend/bridge.js`（本项目自有） | 模拟 File System Access API，把浏览器 API 翻译成 Tauri IPC / devserver HTTP |

`getFile()` 是**懒加载 File 代理**：扫描阶段只取目录元数据，字节仅在 Worker 真正分析时读取一次；
EXIF 只读文件头部几十 KB。

### 抗注入层（`hookguard.rs`）

游戏加加（GamePP）等注入型覆盖层软件会在每个进程创建固定名字的 IPC 内核对象，失败时进入
重试风暴冻结窗口。程序启动最早期抢先创建这些对象名（Local + Global 命名空间），让钩子连接到
哑对象。配合 `.cargo/config.toml` 的 512 MB 主线程栈保留，可在该环境下正常启动。

---

## 快速开始

```bash
# 1. 重建前端（必需；离线优先，本仓库不含版权资源）
node tools/rebuild_frontend.js --offline

# 2. 构建（无需任何外部依赖；视频封面/元数据走 Windows Shell）
cd src-tauri && CARGO_TARGET_DIR=target-final cargo build --release
# → src-tauri/target-final/release/pudone-photo-organizer.exe
```

完整依赖版本、校验值、devserver、测试与排错：**[BUILD.md](BUILD.md)**。

---

## 目录结构

```
pudone-photo-organizer/
├── src-tauri/                   # Rust 工程
│   ├── Cargo.toml / Cargo.lock / build.rs / tauri.conf.json
│   ├── .cargo/config.toml       # 主线程栈 512 MB
│   ├── src/main.rs              # 13 个 Tauri command + 单元测试
│   ├── src/video.rs             # 流式 SHA-256 + Shell 元数据
│   ├── src/shellmedia.rs        # Windows Shell 封面/属性
│   ├── src/hookguard.rs         # 注入钩子 IPC 对象遮蔽
│   └── icons/
├── src-desktop/bridge.js        # ★ 桌面桥接层（自有代码；构建时复制进 frontend/）
├── frontend/                    # （不提交，由 tools/rebuild_frontend.js 重建）站点版权资源
├── tools/                       # ★ 前端重建、钉版与补丁（构建链，全部保留）
│   ├── rebuild_frontend.js      # 重建入口：缓存 / 联网+pin / 已构建归档
│   ├── upstream-pin.json        # 固定的上游字节指纹（大小 + SHA-256）
│   ├── cache_frontend.js        # 生成离线归档 upstream-cache/*.tar.gz
│   ├── pin_upstream.js / http_get.js / verify_anchors.js
│   ├── patch_*.js               # 补丁链（顺序敏感，见 BUILD.md §2）
│   └── upstream-cache/          # （不提交）离线重建归档，构建依赖
├── devserver/                   # 无 Rust 环境下的前端验证
│   └── server.js / make_testphotos.py / cdp-eval.js
├── README.md                    # 本文件
└── BUILD.md                     # 构建权威文档
```

> `LICENSE` / `NOTICE` 存在于本地工作区，但**不在 git 索引中**（不上传 GitHub）。

---

## 许可与署名

**本项目自有代码**（`src-tauri/`、`src-desktop/bridge.js`、`tools/`、`devserver/`）
由 **MadLife77** 整合编写，采用 MIT（许可文本见本地 `LICENSE`）。

**不属于本项目、也不在仓库分发的部分**：

- `frontend/` 中的界面资源 —— 版权归 **pudone!**，由 `tools/rebuild_frontend.js` 从上游获取，
  仅限个人本地复刻使用，**不得再分发**。
- 视频检测的**行为设计**参考了 [0x90d/videoduplicatefinder](https://github.com/0x90d/videoduplicatefinder)
  （AGPL-3.0）的公开文档与行为语义，**代码为独立实现，未复制其源码**。

第三方版权与许可的完整说明见本地 `NOTICE`。

> exe 帮助/介绍页（「返回首页 →」下方）保留一行作者水印：**由 MadLife77 整合生成**。
> 这是程序中唯一出现作者水印的位置。
