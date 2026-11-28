# pudone 照片整理 · Windows 桌面版

把 [pudone! 在线照片整理](https://pudone.com/zh/photo-organizer) 完整搬到 Windows 桌面的程序：
**双击 `.exe` 即可运行，全部功能离线可用**。照片与视频的重复/相似/模糊/大文件检测都在本机完成，
删除前自动备份、随时可恢复；文件读取、复制、删除等系统能力由 Rust 承担。

- **形态**：Rust（Tauri 2 + 系统 WebView2），单文件 `pudone-photo-organizer.exe`，
  无需安装任何运行时（WebView2 为 Windows 10/11 自带）。
- **界面**：打包 pudone.com 照片整理页面的前端资源，离线加载。
- **范围**：仅照片整理这一个工具。

> ### ⚠️ 本仓库不含 `frontend/`
>
> 界面资源版权归 pudone! 所有，不随本仓库分发。构建前必须先重建：
>
> ```bash
> node tools/rebuild_frontend.js
> ```
>
> 详见 **[BUILD.md §2](BUILD.md#2-重建-frontendcopyrighted)**。
>
> **本项目不跟随上游更新。** `tools/upstream-pin.json` 固定了经过验证的确切字节指纹；
> 上游发布新版或断网时，用本地归档离线重建即可，**不受上游变动影响**：
>
> ```bash
> node tools/rebuild_frontend.js --offline
> ```
>
> 归档生成方式见 **[BUILD.md §2.3](BUILD.md#23-上游漂移与离线构建)**。

---

## 它做什么

| 视图 | 照片 | 视频 |
| --- | --- | --- |
| **精确重复** | 整文件 SHA-256 | 体积分桶 + 流式 SHA-256 |
| **相似** | 8×8 dHash 汉明聚类（阈值可调，默认 5） | ffmpeg 均匀采样 6 帧 → 32×32 灰度 SAD（阈值复用同一滑杆） |
| **模糊/低质** | 4 邻域拉普拉斯方差（默认阈值 100） | 采样帧方差中位数；另标分辨率 <640、码率 <500 kbps |
| **全部文件** | 按体积/时间/名称/尺寸排序 + Top20 体积条 | 同左，视频单独一条 Top20 |

另含：时间轴视图、五语言界面、筛选（文件名/体积/日期/扩展名）、单击勾选 / Shift 连选 /
拖拽框选、双击用系统默认应用打开、「保留这张删其余」一键操作、CSV 导出。

**安全删除**：每个文件先复制到照片文件夹内的 `临时回收\<时间戳>\`（保持原相对路径），
**复制成功才删除**；备份失败则跳过并标红。支持一键撤销恢复与批次管理。

> 旧版本用的目录名是 `_pudone_backup`。新版本改名为 **`临时回收`**，但**同时识别旧目录名**：
> 扫描会跳过两者，老备份不会丢。备份批次记录存在 IndexedDB 里，与目录名无关。

**删除都进系统回收站**：无论是「删除所选」删掉照片，还是在「备份管理」里彻底清空一批备份，
文件都是移入 **Windows 回收站**（可还原），而不是永久删除。回收站不可用时（网络盘等）
才退回永久删除，保证删除功能不会整体失效。

**性能**：哈希/感知哈希/清晰度/缩略图/EXIF 按「路径 + 体积 + 修改时间」缓存在 IndexedDB，
二次扫描只处理变更文件。上万张不卡。

---

## 架构

| 层 | 归属 | 说明 |
| --- | --- | --- |
| 界面 / 视图 / 聚类 / 勾选逻辑 | 站点原 JS（WebView2 内运行） | 与在线版同一引擎、同一份代码 |
| 照片算法（SHA-256、dHash、拉普拉斯、缩略图） | 站点原 Worker（WebView2 内运行） | **刻意保留在前端**：Chromium 的重采样滤波与任何 Rust 图像库都有数值差异，移过去会让分组结果偏离在线版 |
| 视频分析 | **Rust**（`src-tauri/src/video.rs`） | 图像 API 解不了视频：ffmpeg 抽帧 → SAD / 拉普拉斯 / 流式 SHA-256 / JPEG 缩略图 |
| 文件系统 | **Rust**（`src-tauri/src/main.rs`，13 个 Tauri command） | 枚举/读/写/复制/移动/删除/建目录；备份与恢复的字节**不经过 JS** |
| 桥接 | `frontend/bridge.js`（本项目自有） | 模拟 File System Access API，把浏览器 API 翻译成 Tauri IPC / devserver HTTP |

`getFile()` 实现为**懒加载 File 代理**：扫描阶段只取目录元数据，字节仅在 Worker 真正分析时
读取一次；EXIF 只读文件头部几十 KB。

### 抗注入层（`hookguard.rs`）

装有游戏加加（GamePP）等注入型覆盖层软件时，其钩子 DLL 会在每个进程创建固定名字的 IPC
内核对象，失败时进入重试风暴冻结窗口。程序启动最早期抢先创建这些对象名（Local + Global
命名空间），让钩子连接到哑对象。配合 `.cargo/config.toml` 的 512 MB 主线程栈保留，
可在该环境下正常启动。Global 命名空间对象需要 `SeCreateGlobalPrivilege`，普通进程无法创建，
该部分风暴无法在应用层中和。

---

## 快速开始

```bash
# 1. 重建前端（必需，本仓库不含版权资源）
node tools/rebuild_frontend.js

# 2. 放 ffmpeg（视频功能需要；照片不需）
#    下载 ffmpeg 9.0.2 essentials → src-tauri/resources/ffmpeg.exe
#    或跳过并在构建时用 --no-default-features

# 3. 构建
cd src-tauri && cargo build --release
# → src-tauri/target/release/pudone-photo-organizer.exe
```

完整依赖版本、校验值、devserver、测试与排错：**[BUILD.md](BUILD.md)**。
面向最终用户的使用说明：[使用说明.md](使用说明.md)。

---

## 目录结构

```
pudone-photo-organizer/
├── src-tauri/                   # Rust 工程
│   ├── Cargo.toml / Cargo.lock
│   ├── build.rs                 # tauri-build
│   ├── tauri.conf.json          # 窗口、CSP、资源目录
│   ├── .cargo/config.toml       # 主线程栈 512 MB
│   ├── src/main.rs              # 13 个 Tauri command + 单元测试
│   ├── src/video.rs             # ffmpeg 抽帧、SAD、拉普拉斯、流式 SHA-256
│   ├── src/hookguard.rs         # 注入钩子 IPC 对象遮蔽
│   ├── resources/ffmpeg.exe     # （不提交，自行放置）
│   └── icons/
├── src-desktop/bridge.js        # ★ 桌面桥接层（自有代码；构建时复制进 frontend/）
├── frontend/                    # （不提交，由 tools/rebuild_frontend.js 重建）
│   └── ...                      # 站点版权资源
├── tools/                       # 前端重建、钉版与补丁
│   ├── rebuild_frontend.js      # ★ 重建入口：缓存 / 联网+pin / 已构建归档
│   ├── upstream-pin.json        # ★ 固定的上游字节指纹（大小 + SHA-256）
│   ├── cache_frontend.js        # 生成离线归档 upstream-cache/*.tar.gz
│   ├── pin_upstream.js          # 检查/接受上游新版本
│   ├── http_get.js              # 上游抓取用的 HTTP 客户端（强制 IPv4 + 重试）
│   ├── patch_manual.js          # 手工改动固化（M1–M5，幂等）
│   ├── patch_entry_final.js     # 入口分片补丁
│   ├── patch_frontend.js        # 视频四视图
│   ├── patch_followup*.js       # 路径/缓存/SAD 度量
│   ├── patch_round5/6/10a.js    # 系统应用打开 / 视图重组
│   ├── upstream-cache/          # （不提交）离线重建归档，含版权资源
│   └── verify_anchors.js        # 锚点校验（换上游版本时先跑）
├── devserver/                   # 无 Rust 环境下的前端验证
│   ├── server.js                # 静态托管 + 同一套命令的 HTTP 实现
│   ├── make_testphotos.py
│   └── cdp-eval.js
├── BUILD.md                     # 构建权威文档
├── 使用说明.md                   # 最终用户说明
├── LICENSE                      # MIT（仅本项目自有代码）
└── NOTICE                       # 第三方版权与许可说明
```

---

## 许可

**本项目自有代码**（`src-tauri/`、`src-desktop/bridge.js`、`tools/`、`devserver/`）
由 **MadLife77** 编写，采用 **[MIT](LICENSE)**。

**不属于本项目、也不在本仓库分发的部分**：

- `frontend/` 中的界面资源 —— 版权归 **pudone!**，由 `tools/rebuild_frontend.js` 从上游获取，
  仅限个人本地复刻使用，**不得再分发**。
- `ffmpeg.exe` —— 遵循其自身许可（essentials 构建含 GPL 组件），分发时需一并提供许可文本。
- 视频检测的**行为设计**参考了 [0x90d/videoduplicatefinder](https://github.com/0x90d/videoduplicatefinder)
  （AGPL-3.0）的公开文档与行为语义（均匀百分比采样、灰度 SAD、时长容差预过滤、暗帧过滤思想），
  **代码为独立实现，未复制其源码**。若未来直接采用其代码，整个项目需转为 AGPL-3.0。

详见 [NOTICE](NOTICE)。
