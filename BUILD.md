# BUILD.md — 从零构建与复现

本文是**唯一的构建权威文档**。按顺序执行完，可以从一个 `git clone` 得到与发布产物等价的
`src-tauri/target-final/release/pudone-photo-organizer.exe`。

> 前置说明：本仓库**不含 `frontend/`**。那是 pudone.com 的版权资源，不随开源仓库分发。
> 构建的第 1 步就是用 `tools/rebuild_frontend.js` 重建它。
> 详见 [§2](#2-重建-frontendcopyrighted)。
>
> **本项目不跟随上游更新。** 上游改版或断网时，走
> [§2.3 离线构建](#23-上游漂移与离线构建) 即可，不依赖上游实时状态。

---

## 目录

1. [环境依赖与版本](#1-环境依赖与版本)
2. [重建 frontend/](#2-重建-frontendcopyrighted)
   - [2.3 上游漂移与离线构建](#23-上游漂移与离线构建) ← **断网/上游改版时看这里**
3. [内嵌 ffmpeg 的来源与放置](#3-内嵌-ffmpeg-的来源与放置)
4. [构建 exe](#4-构建-exe)
5. [产物校验](#5-产物校验)
6. [devserver：不装 Rust 也能验前端](#6-devserver不装-rust-也能验前端)
7. [测试与环境变量](#7-测试与环境变量)
8. [常见问题](#8-常见问题)

---

## 1. 环境依赖与版本

| 依赖 | 版本（本项目验证通过） | 用途 | 安装 |
| --- | --- | --- | --- |
| **Rust**（stable-msvc） | `rustc 1.100.1` / `cargo 1.100.1` | 编译 Rust 侧 | `winget install Rustlang.Rustup` 或 [rustup-init.exe](https://win.rustup.rs) `-y --default-toolchain stable-x86_64-pc-windows-msvc --profile minimal` |
| **MSVC 生成工具 + Windows SDK** | VS Build Tools 2022（含「使用 C++ 的桌面开发」） | 提供 `link.exe` 与系统库 | 勾选 `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` + `Microsoft.VisualStudio.Component.Windows11SDK.22621` |
| **WebView2 Runtime** | Windows 10/11 一般已自带 | 运行时渲染界面 | 检查 `C:\Program Files (x86)\Microsoft\EdgeWebView\Application` 是否存在 |
| **Node.js** | `>= 18`（本项目用 `22.12.0`） | `tools/rebuild_frontend.js`（内置 `fetch`）、devserver | [nodejs.org](https://nodejs.org/) |
| **Python**（可选） | 3.x | `devserver/make_testphotos.py` 生成测试照片 | [python.org](https://www.python.org/) |

Rust 依赖已在 `src-tauri/Cargo.toml` 固定，主要项：

```toml
tauri       = "2"      # Tauri 2（系统 WebView2）
serde       = "1"
serde_json  = "1"
rfd         = "0.15"   # 原生文件夹选择对话框
base64      = "0.22"   # 视频帧数据传给前端
sha2        = "0.10"   # 视频流式 SHA-256
```

`src-tauri/Cargo.lock` **已提交**，用于锁定完整的传递依赖树，保证可复现构建。

---

## 2. 重建 frontend/（COPYRIGHTED）

### 为什么不在仓库里

`frontend/` 是从 `https://pudone.com/zh/photo-organizer` 抓取的站点前端资源
（HTML / CSS / JS / Worker / 图标）。**其版权归 pudone! 所有**，本项目仅按需求用于
个人本地复刻。公开开源仓库不能包含这些资源，否则等同于再分发他人版权物。

### 一条命令重建

```bash
# 在仓库根目录执行
node tools/rebuild_frontend.js
```

脚本按以下**优先级**自动选择路径（详见 [§2.3](#23-上游漂移与离线构建)）：

| 优先级 | 触发条件 | 行为 |
| --- | --- | --- |
| ① 本地归档 | `tools/upstream-cache/raw.tar.gz` 存在 | **完全离线**还原，不访问网络 |
| ② 联网 + 严格比对 | 无归档，或显式 `--no-cache` | 抓取上游，逐文件比对 `tools/upstream-pin.json` |
| ③ 已构建归档 | `--rebuilt-cache-only` | 直接还原打好的 `frontend/`，跳过补丁 |

然后对 `index.html` 注入两处桌面化改动，按固定顺序打完全部补丁，
最后打印四个主分片的 SHA-256 并与 `EXPECTED_SHA` 比对。

产物落在 `frontend/`，与发布 exe 内嵌的资源**字节级一致**。

### index.html 的两处修改

站点原版 HTML 只做两处改动（其余逐字节保持原样）：

1. **删除 Google Analytics**——移除 `googletagmanager` 脚本与 `google-adsense-account` meta，
   保证运行时**不发起任何外部请求**。
2. **注入两个引导脚本**，位置在任何应用脚本之前：
   - *路径归一化*：把 `/zh/photo-organizer/index.html` 归一回 `/zh/photo-organizer`，
     让 React Router 看到与网站一致的路径；
   - *`<script src="/bridge.js">`*：桌面桥接层，把 File System Access API 换成 Tauri IPC。

### 补丁链（顺序敏感）

`tools/` 下这些脚本必须按下表顺序执行（`rebuild_frontend.js` 已内置）：

| 阶段 | 脚本 | 作用 |
| --- | --- | --- |
| A | `patch_entry_final.js` | 入口分片：删 logo/分享/全屏/胶囊顶栏、⋮ 菜单改右侧抽屉、删「加入我的」「反馈」、指南页精简、`seo.useFree` 改文案 |
| A | `patch_manual.js` | **手工改动固化**：M1 返回键改发 `pud-home` 事件、M2 监听 `pud-home` 清空文件夹态、M3 五语言补 `po.nVideos`/`po.nFiles`/`po.top20v`、M5 隐藏原悬浮坞 |
| B | `patch_frontend.js` | 视频四视图：扩展名白名单、`VIDEO_EXTS`、视图键、i18n、`GtVideo` 聚类、码率低质判定 |
| B | `patch_followup.js` | 视频分析用绝对路径（`__poPath`）、分析失败不写缓存、统计口径按照片计 |
| B | `patch_followup2.js` | 相似视频度量从 min-link 汉明改为 **32×32 灰度 SAD**（`grayFrames`） |
| B | `patch_round5.js` | 双击/详情预览接入系统默认应用（视频分支） |
| B | `patch_round6.js` | 双击/详情预览改为**全类型**都走系统默认应用 |
| B | `patch_round10a.js` | 标签重组（全部照片/全部视频/全部文件）、排序控件扩到三视图、落地页恢复 ❓、计数合并 |
| C | `patch_manual.js --late` | **手工改动固化**：M4 把 M3 的新键接到渲染点（`grayFrames` 透传、分组量词、Top20 条与文案切换） |
| D | `patch_trash.js` | **备份目录改名「临时回收」**：`_pudone_backup` → `临时回收`（保留旧名别名，扫描同时跳过两个名字）、25 条界面文案同步 |
| E | `patch_timeline.js` | **时间轴显示全部文件**：遍历 `O.concat(Vv)`、日期分组量词改 `po.nFiles`、标签计数 `O.length+Vv.length` |
| F | `patch_remove_vsim.js` | **移除「相似视频」**：删 `GtVideo()`、视图键 `vsim`、5 语言 i18n、图标、视图分支、标签计数、`grayFrames` 透传 |
| G | `patch_remove_vblur.js` | **移除「视频低质/模糊」**：删 `KbV()`、视图键 `vblur`、5 语言 i18n、图标、视图分支、标签计数；照片模糊（`blurThreshold` / `po.view.blur`）保持不动 |
| I | `patch_video_cover.js` | **视频封面改 Windows Shell**：配合 `src-tauri/src/shellmedia.rs`，封面与宽高/时长由系统 Shell 提供，不再依赖 ffmpeg；元数据取不到时卡片显示灰色「数据异常」而非「无法解码」 |
| H | `patch_remove_backup.js` | **移除「备份管理」+ 详情缩略图 + 重复视频组入口**：删备份抽屉/批次预览/IndexedDB `backups` 仓/恢复与清空逻辑/19 条 i18n；`eo()` 改为直接 `removeEntry`（bridge 传 `toTrash:true` → Rust `SHFileOperationW` 进回收站）；详情面板缩略图回退到 `window.__pudThumbUrl`；概览加「重复视频组」磁贴；同步入口分片与介绍页里「删除前自动备份」的宣传文案 |

> **为什么分两阶段调用 `patch_manual.js`**：M4 修改的行由阶段 B 的 `patch_frontend.js`
> 生成，必须等它执行完才存在。阶段 C 因此单独调用。
>
> **为什么阶段 D/E/F/G/H 必须在最后**：它们改的是 i18n 文案、目录名常量和视图结构，
> 而阶段 B/C 会重新生成并改写这些位置；放在最前会被覆盖。
>
> **阶段 F/G/H 之后，`patch_frontend.js` / `patch_followup2.js` / `patch_manual.js` 里
> 提到的 `GtVideo`、`grayFrames`、32×32 灰度 SAD、`KbV`、备份批次已全部被删除**。这些脚本
> 本身不改，因为它们作用于「上游原始分片」，删除动作由阶段 F/G/H 统一收口。

`patch_round7a/7b/7b2/8a/8b/8fix/10bc/10c/10e/fixheader/fixheader2` 是历史中间稿，
其最终效果已被 `patch_entry_final.js` + 本项目的 `bridge.js` 取代，**不再参与构建**，
保留仅为追溯锚点与做 `verify_anchors.js` 校验。

### 2.3 上游漂移与离线构建

**本项目的定位：不跟随上游更新，优先保证「上游一旦改动，本地仍然可用」。**

`tools/upstream-pin.json` 记录了一套**经过验证的确切字节**（15 个分片 + 4 个静态资源 +
4 个路由 HTML，各含 `size` 与完整 `sha256`）。重建时任何不符都会被拒绝，而不是悄悄
拿新版字节去打旧补丁——那会产出半套改动，比直接失败更危险。

#### 三条路径

**路径 ① — 本地归档（推荐，完全离线）**

```bash
node tools/rebuild_frontend.js --offline
```

从 `tools/upstream-cache/raw.tar.gz` 还原**完整上游快照**（15 个分片 + 4 个静态资源 +
4 个未注入的原始 HTML），逐个比对 pin，然后注入 HTML 并打补丁。
**不访问网络**，因此上游改版、限流、下线都不影响。

归档怎么来：

```bash
# 在一次验证通过的联网构建之后执行（只需做一次）
node tools/rebuild_frontend.js --no-cache   # 联网重建，并落盘原始快照
node tools/cache_frontend.js --force        # 打包归档
```

产出两个文件（均**不提交**，见 [NOTICE §2.5](NOTICE)）：

| 归档 | 内容 | 体积 |
| --- | --- | --- |
| `tools/upstream-cache/raw.tar.gz` | 完整上游快照：分片 + 静态 + **未注入**的原始 HTML | ≈ 480 KB |
| `tools/upstream-cache/rebuilt.tar.gz` | 打完补丁 + 注入后的 frontend/（不含 bridge.js） | ≈ 1 MB |

> 归档仍是 pudone.com 的版权资源，只是换了存放形式，`.gitignore` 已排除。
> 若你的场景要求仓库完全不含版权资源，就不要生成它，走路径 ②。

**路径 ② — 联网 + 严格比对（默认兜底）**

```bash
node tools/rebuild_frontend.js --no-cache
```

抓取上游，逐文件比对 pin 的 `size` 与 `sha256`。**全部一致才继续。**

**路径 ③ — 直接还原已构建产物**

```bash
node tools/rebuild_frontend.js --rebuilt-cache-only
```

用 `rebuilt.tar.gz` 直接铺出 `frontend/`，跳过补丁阶段。适合只想要一个能构建的
前端、不关心补丁过程的情况。

#### 参数一览

| 参数 | 行为 |
| --- | --- |
| （无） | 自动：有归档用归档，否则联网 |
| `--offline` | 强制离线；无归档则报错并说明怎么生成 |
| `--no-cache` | 强制联网抓取，忽略归档 |
| `--skip-fetch` | 复用现有 `frontend/`，只重打补丁（需已有 `.upstream` 原始副本） |
| `--rebuilt-cache-only` | 只从 `rebuilt.tar.gz` 还原 |

#### 上游漂移时的明确报错

分片大小或哈希与 pin 不符时，脚本**立即中止**并打印完整诊断，例如：

```
════════════════════════════════════════════════════════════════
  上游漂移：抓到的资源与 tools/upstream-pin.json 不一致
════════════════════════════════════════════════════════════════

  上游资源与 pin 不符 — assets/index-Rt5cYZTs.js
         SHA-256 不符：
         pin  95e605becff8e3dd76ab244e506426a8f5e62d95b4c3fab1bd38f8e0e661faaf
         上游 <实际哈希>

  这通常意味着 pudone! 发布了新版本的前端。本项目**不同步上游**，
  因此三个选择：

    (a) 用本地归档离线重建（推荐，且不受上游影响）：
        node tools/rebuild_frontend.js --offline
    (b) 若你手上有之前验证通过的 frontend/：
        node tools/cache_frontend.js --force
        node tools/rebuild_frontend.js --offline
    (c) 确实要跟进上游新版本：
        node tools/pin_upstream.js --accept-new
        然后按输出提示核对补丁锚点（node tools/verify_anchors.js）
```

**网络不可达**时同样给出可操作提示，而不是一堆堆栈：

```
✗ 无法访问上游：fetch failed

  且本地没有归档。你需要其中一样：
    · 网络可达，或
    · tools/upstream-cache/raw.tar.gz（见 BUILD.md §2.3）
```

#### 确实要跟进上游新版本时

```bash
node tools/pin_upstream.js                # 只检查差异，不改文件
node tools/pin_upstream.js --accept-new   # 接受上游当前字节
```

`--accept-new` 只更新**字节指纹**，不会让补丁自动适配。上游若改了代码结构，补丁锚点
会失配，必须再：

1. `node tools/rebuild_frontend.js --no-cache` — 用新字节重建；
2. 若报锚点失配 → 更新对应 `patch_*.js` 的 `old`/`new`；
3. 核对产物，把新的 SHA-256 写进 `rebuild_frontend.js` 的 `EXPECTED_SHA`；
4. `node tools/cache_frontend.js --force` — 重新归档。

> 本项目**不打算**长期跟上游。日常维护只需保证归档存在，构建就不受上游影响。

### 复原失败的降级表现

`frontend/` 缺失时：

- **`cargo build` 会直接失败**——`tauri.conf.json` 的 `frontendDist` 指向 `../frontend`，
  构建脚本找不到资源目录。这是刻意的：宁可构建失败，也不要产出一个打不开的 exe。
- **`devserver` 无法启动**——`server.js` 静态托管 `../frontend`。

所以顺序必须是：先 `node tools/rebuild_frontend.js`，再 `cargo build`。
只要手上有归档（或能联网），这一步总能完成；**不会出现「因为上游改了所以永远构建不出来」**。

---

## 3. 内嵌 ffmpeg 的来源与放置

### 为什么要它

视频无法用浏览器图像 API 解码，也没有跨平台内置解码器。视频检测（重复/相似/模糊/大文件）
全部依赖 ffmpeg 抽帧：均匀采样 6 帧 → 32×32 灰度 SAD、128×128 拉普拉斯清晰度、流式 SHA-256、
256px JPEG 缩略图。**照片功能完全不需要 ffmpeg。**

### 版本与来源

| 项 | 值 |
| --- | --- |
| 版本 | **ffmpeg 9.0.2 essentials build** |
| 来源 | [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) 的 `ffmpeg-release-essentials.zip` |
| 平台 | `ffmpeg.exe`（Windows x64 静态构建） |
| 体积 | 约 **105 MB**（`105,423,872` 字节） |
| 许可 | essentials 构建**含 GPL 组件**（`--enable-gpl --enable-version3`），随包分发需一并提供其许可文本 |

下载后解压，取其中的 `ffmpeg.exe`，放到：

```
src-tauri/resources/ffmpeg.exe
```

`src-tauri/src/video.rs` 通过 `include_bytes!("../resources/ffmpeg.exe")` 把它**编译进 exe**，
首次分析视频时自动释放到 `%LOCALAPPDATA%\local.photo-organizer.pudone\bin\ffmpeg.exe` 并复用。
因此 `target-final/release/pudone-photo-organizer.exe` 才有约 115 MB。

### 现在还需要 ffmpeg 吗

**默认不需要了。** 视频封面与宽高/时长改由 **Windows Shell** 提供
（`src-tauri/src/shellmedia.rs`，走 `IShellItemImageFactory` 与 `IPropertyStore`），
就是资源管理器显示视频封面用的同一套 API，不引入任何解码器。

取图顺序（`video.rs`）：

1. 磁盘缓存 `%TEMP%\pudone-thumbs`（键 = 路径 + 体积 + 修改时间）
2. **Windows Shell 封面**（不需要 ffmpeg）
3. ffmpeg 抽帧（老系统 / Shell 认不出的特殊容器才走这里）
4. 占位图

ffmpeg 现在只作为**第 3 级兜底**。不内嵌它时用
`cargo build --release --no-default-features`，exe 约 **8.7 MB**，视频功能完整可用。

### 找不到文件时

- `Cargo.toml` 的默认特性 `embedded-ffmpeg` 需要该文件存在。**没有它请显式关闭特性**：

  ```bash
  cd src-tauri
  cargo build --release --no-default-features
  ```

  这样视频功能退化为运行时查找 ffmpeg，exe 也回到约 8.5 MB。

### 运行时查找优先级

可运行时的 ffmpeg 解析顺序（见 `video.rs::locate_ffmpeg`）：

1. `PUD_FFMPEG` 环境变量指定的路径
2. 主程序同目录（或同目录 `bin\`）下的 `ffmpeg.exe`——**可自行替换版本**
3. exe 内嵌版（释放到应用数据目录）
4. 系统 `PATH` 中的 `ffmpeg`

没有可用 ffmpeg 时：视频条目仍会被列出，但标记「无法分析」并弹提示；**照片功能不受影响**。

---

## 4. 构建 exe

### 完整复现命令序列（从空目录开始）

```bash
git clone <repo> pudone-photo-organizer
cd pudone-photo-organizer

# ── 1. 重建前端 ────────────────────────────────────────────────
# 有本地归档时（推荐，离线、不受上游影响）：
node tools/rebuild_frontend.js --offline
# 无归档时（需要能访问 pudone.com；会自动探测系统代理，也可显式指定）：
node tools/rebuild_frontend.js
HTTPS_PROXY=http://127.0.0.1:7897 node tools/rebuild_frontend.js   # 显式走代理
# 期望看到四个 ✓ 的 SHA-256 指纹

# ── 2. 放置 ffmpeg（视频功能需要；只要照片可跳过并用 --no-default-features）──
# 下载 ffmpeg 9.0.2 essentials（见 §3），解压后取 ffmpeg.exe：
mkdir -p src-tauri/resources
cp /path/to/ffmpeg.exe src-tauri/resources/ffmpeg.exe

# ── 3. 构建 ────────────────────────────────────────────────────
cd src-tauri
cargo test --release      # 可选：Rust command 层单测
cargo build --release
# → src-tauri/target/release/pudone-photo-organizer.exe
```

### 分步说明

```bash
# 0. 前置：已完成 §2 的 node tools/rebuild_frontend.js，且 frontend/ 存在
# 0. 前置：已按 §3 放置 src-tauri/resources/ffmpeg.exe（或决定用 --no-default-features）

cd src-tauri

# 1. 可选：跑 Rust command 层单元测试（不需要图形界面）
cargo test --release

# 2. 构建
cargo build --release
```

产物：**`src-tauri/target/release/pudone-photo-organizer.exe`**

发布用的 `target-final/` 目录只是同一份代码换了个 `CARGO_TARGET_DIR` 的构建目录，
若要严格复现发布路径：

```bash
cd src-tauri
CARGO_TARGET_DIR=target-final cargo build --release
# → src-tauri/target-final/release/pudone-photo-organizer.exe
```

`tauri.conf.json` 中 `bundle.active = false`（不生成安装器/MSI），exe 为单文件，
可任意改名或复制到别处双击运行。

构建耗时：首次约 2–15 分钟（取决于网络拉 crate），增量构建很快。
实测干净构建约 2 分钟（rustc 1.100.1，已缓存 crate）。

### 主线程栈（`.cargo/config.toml`）

`src-tauri/.cargo/config.toml` 把主线程栈保留空间设为 512 MB：

```toml
[target.x86_64-pc-windows-msvc]
rustflags = ["-C", "link-args=/STACK:536870912"]
```

原因：某些常驻注入型软件（如游戏加加/GamePP 的覆盖层钩子）会在窗口与 WebView2 初始化
链路上反复重试，默认栈在深调用链下可能溢出导致闪退。只是**保留**而非提交，无内存代价。
若你的机器没有此类软件，可删除该文件恢复默认。

---

## 5. 产物校验

### 前端分片（`tools/rebuild_frontend.js` 会自动比对）

| 文件 | 字节数 | SHA-256 |
| --- | --- | --- |
| `frontend/assets/index-CfLTES7r.js` | 1,058,793 | `d9eca17e4c91fc7c97c885d70779b125da30b700ffa3e98faa21aaa13347778e` |
| `frontend/assets/index-Rt5cYZTs.js` | 97,247 | `b2caa967fdd3f6f0514f90967f7c3b06c3057fbc9e3cfb27ae83b83ad5e37aed` |
| `frontend/assets/ToolPageWrapper-9hNFy47P.js` | 9,505 | `899a35d84136491add599f67e76fcc35376857d0d2a622e42c93eea36c3d5ebf` |
| `frontend/assets/index-C9H08oP3.css` | 397,563 | （未经修改，与上游一致） |
| `frontend/assets/index-Dd60Erq8.js` | 18,050 | （未经修改，与上游一致） |

### 上游原始分片（打补丁前，用于核对版本）

完整清单见 `tools/upstream-pin.json`（15 个分片 + 4 个静态 + 4 个路由，各含 size 与 sha256）。
以下是三个主分片：

| 文件 | 字节数 | SHA-256（前 16 位） |
| --- | --- | --- |
| `assets/index-CfLTES7r.js` | 1,060,406 | `edfd8bae1f7578a7` |
| `assets/index-Rt5cYZTs.js` | 91,947 | `95e605becff8e3dd` |
| `assets/ToolPageWrapper-9hNFy47P.js` | 9,544 | `80e25957f59948e9` |

### 最终 exe

| 构建方式 | 实测体积 | 说明 |
| --- | --- | --- |
| 默认（内嵌 ffmpeg） | **114,109,952 B**（约 108.8 MiB） | 2026-11-29 用 rustc 1.100.1 干净构建实测 |
| `--no-default-features` | 约 8.5 MB | 不内嵌 ffmpeg |

> **exe 不做字节级复现**：Rust 构建含时间戳与路径，体积和哈希会随工具链版本、
> 构建目录浮动。**严格的校验点是上面三个前端分片的 SHA-256**——只要它们匹配，
> 前端功能就与原始产物完全一致。
>
> 另注：exe 体积应稳定在 114 MB 上下。若明显偏大，检查 `frontend/` 里是否混入了
> 调试文件（`.bak`/`.corrupted`/`.upstream`）——Tauri 会把 `frontend/` 整个目录
> 嵌进去。当前重建流程不会产生这类文件。

---

## 6. devserver：不装 Rust 也能验前端

在没有 Rust 环境（或不想等编译）时，可以用 devserver 完整验证前端 + bridge 逻辑。
它实现与 Tauri 命令**完全相同**的命令集，只是走 HTTP 而不是 IPC。

```bash
cd devserver

# 1. 生成 17 张可精确预期结果的测试照片（可选，需 Python 3 + Pillow）
python make_testphotos.py

# 2. 启动（默认 8377 端口，默认静态目录 ../frontend）
node server.js
```

然后浏览器打开 `http://127.0.0.1:8377/zh/photo-organizer`，点「选择照片文件夹」，
会自动加载 `devserver/testphotos`。

```bash
# 自定义测试目录与端口
node server.js D:\some\photos 9000
```

**前置**：`frontend/` 必须存在（先跑 §2）。

其它文件：

| 文件 | 用途 |
| --- | --- |
| `devserver/cdp-eval.js` | 通过 CDP 对运行中的 exe 驱动页面求值（调试/自动化） |
| `devserver/make_testphotos.py` | 生成 17 张测试照片集 |
| `devserver/testphotos/` | （生成物，已 gitignore） |

---

## 7. 测试与环境变量

### 单元测试

```bash
cd src-tauri
cargo test --release
```

覆盖 Rust 命令层：`list_dir`/`stat_file`/`read_file_range` 往返、写/截断/复制/移动/删除、
`laplacian_variance` 锐利度排序、内嵌 ffmpeg 原子释放、`parse_probe` 字段解析。

### 前端锚点校验

确认补丁锚点在上游原始分片上仍唯一命中（换上游版本后先跑这个）：

```bash
node tools/verify_anchors.js <上游原始入口分片>
```

### 自动化钩子（环境变量，仅测试用）

| 环境变量 | 作用 |
| --- | --- |
| `PUD_AUTO_PICK=<目录>` | 点「选择照片文件夹」时跳过对话框，直接返回指定目录（CI/自动化验收） |
| `PUD_DATA_DIR=<目录>` | 覆盖 WebView2 数据目录（默认 `%LOCALAPPDATA%\local.photo-organizer.pudone`） |
| `PUD_FFMPEG=<路径>` | 指定 ffmpeg 可执行文件，优先级最高 |
| `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223` | 开 CDP 调试端口（配合 `devserver/cdp-eval.js`） |

---

## 8. 常见问题

**`cargo build` 报找不到 `frontend` 目录**
先执行 §2 的 `node tools/rebuild_frontend.js`（有归档就加 `--offline`）。

**上游出了新版 / 网站打不开 / 断网，还能构建吗？**
能，见 [§2.3](#23-上游漂移与离线构建)。只要保留 `tools/upstream-cache/raw.tar.gz`，
`node tools/rebuild_frontend.js --offline` 就能完全离线重建，**不受上游任何变动影响**。
没有任何归档时才需要联网。

**`rebuild_frontend.js` 报「上游资源与 pin 不符」**
这是**刻意**的拒绝，不是 bug。脚本发现上游字节与你验证过的版本不同，就不拿未知
字节去打旧补丁。按提示走：优先 `--offline` 用归档；确实要跟新版本再用
`node tools/pin_upstream.js --accept-new`。
**不要**手工改 pin 里的哈希来绕过校验。

**`rebuild_frontend.js` 报 `--offline 需要 tools/upstream-cache/raw.tar.gz`**
归档还没生成或不在这台机器上（`.gitignore` 排除，不随仓库分发）。
在任一可联网的机器上跑一次 `node tools/rebuild_frontend.js` 然后
`node tools/cache_frontend.js --force`，把 `tools/upstream-cache/` 复制过来即可。
归档只含 pudone.com 的公开静态资源，不含任何私密数据。

**`rebuild_frontend.js` 报补丁「命中 0 次 / 命中 2 次」**
上游分片变了，锚点不再唯一。先跑 `verify_anchors.js` 定位，再更新对应补丁脚本。

**网络明明通，脚本却报 fetch 失败 / 抓得很慢**
脚本用 `tools/http_get.js`（node:https，强制 IPv4 + 重试）而不是全局 fetch——
实测 Node 内置 undici 对该站点会 `Connect Timeout`。

**抓取会走系统代理吗？** 会，但需要它自己找到。`node:https` 不像浏览器那样自动
读系统代理设置，所以 `http_get.js` 按以下顺序探测：

1. 环境变量 `HTTPS_PROXY` / `https_proxy` / `HTTP_PROXY` / `http_proxy`（优先）
2. 本机常见代理端口（7897 / 7890 / 10809 / 1080 / 8080 …）逐个探测，第一个在监听的就用
3. 都没有 → 直连

实测差异极大：直连单文件 1060406 B 要 **199.8 秒**，走本地代理 **0.3 秒**。
如果你知道代理地址，直接指定最稳：

```bash
HTTPS_PROXY=http://127.0.0.1:7897 node tools/rebuild_frontend.js
```

强制不走代理（排查代理本身的问题时用）：

```bash
NO_PROXY=1 node tools/rebuild_frontend.js
```

建议无论如何都生成一次归档，之后 `--offline` 就再也不用碰网络。

**视频不显示 / 无缩略图**
检查是否放了 `src-tauri/resources/ffmpeg.exe` 并用默认特性构建；或运行时把 `ffmpeg.exe`
放到主程序同目录。照片功能不受影响。

**双击后闪退，机器装有游戏加速器/覆盖层软件（游戏加加/GamePP 等）**
本工程已内置两道防线（512 MB 主线程栈 + `hookguard.rs` 的 IPC 对象遮蔽）。
**排查顺序**：① 完全退出 GamePP（含托盘与后台服务）后重试；② 重启电脑清掉卡死的
僵尸进程与钩子状态；③ 若日志出现 `Failed to create webview ... 灾难性故障`，
说明 WebView2 创建被注入钩子拦截——此时**同机器上任何** Tauri/WebView2 程序都会同样
失败，属环境问题而非本程序缺陷。可先 `tasklist | findstr GamePP` 确认。

**首次扫描慢**
正常，取决于照片总量与磁盘。二次扫描只处理新增/变更文件（缓存键为「路径|体积|修改时间」）。
