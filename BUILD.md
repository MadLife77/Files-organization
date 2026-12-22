# BUILD.md — 从零构建与复现

本文是**唯一的构建权威文档**。按顺序执行可从 `git clone` 得到发布用的 exe。

> **前置**：本仓库**不含 `frontend/`**——那是需要从上游获取的前端资源，由
> `tools/rebuild_frontend.js` 在构建时生成。构建第 1 步就是重建它。
>
> **本项目不跟随上游更新。** 上游改版或断网时走 [§2.3](#23-上游漂移与离线构建) 离线构建。

---

## 目录

1. [环境依赖与版本](#1-环境依赖与版本)
2. [重建 frontend/（COPYRIGHTED）](#2-重建-frontendcopyrighted)
   - [2.3 上游漂移与离线构建](#23-上游漂移与离线构建)
   - [2.4 补丁链顺序](#24-补丁链顺序)
3. [视频能力：不需要任何外部依赖](#3-视频能力不需要任何外部依赖)
4. [构建 exe](#4-构建-exe)
   - [4.5 预览：视图顺序 + 单窗口翻页](#45-预览视图顺序--单窗口翻页)
5. [产物校验](#5-产物校验)
6. [devserver：不装 Rust 也能验前端](#6-devserver不装-rust-也能验前端)
7. [测试与环境变量](#7-测试与环境变量)
8. [常见问题](#8-常见问题)

---

## 1. 环境依赖与版本

| 依赖 | 版本（本项目验证通过） | 用途 |
| --- | --- | --- |
| Rust（stable-msvc） | `rustc 1.100.1` / `cargo 1.100.1` | 编译 Rust 侧 |
| MSVC 生成工具 + Windows SDK | VS Build Tools 2022 | `link.exe` + 系统库 |
| WebView2 Runtime | Windows 10/11 一般已自带 | 运行时渲染 |
| Node.js | `>= 18`（本项目用 `22.12.0`） | `rebuild_frontend.js`、devserver |

Rust 依赖固定在 `src-tauri/Cargo.toml`（tauri 2 / serde / serde_json / rfd / base64 / sha2），
**无 ffmpeg 或任何外部解码器依赖**。

---

## 2. 重建 frontend/（COPYRIGHTED）

### 为什么不在仓库里

`frontend/` 是程序运行时加载的界面资源（HTML / CSS / JS / Worker / 图标），
通过 `tools/rebuild_frontend.js` 从上游获取并按本项目需求打补丁生成。

不把它提交进仓库有三个技术原因：

1. **体积**——几十个分片，每次改动都产生大量二进制 diff；
2. **可复现**——`tools/upstream-pin.json` 固定了确切字节指纹，重建结果可校验；
3. **可替换**——资源版本与代码版本解耦，上游变动不影响已有构建。

### 一条命令重建

```bash
node tools/rebuild_frontend.js --offline
```

脚本按优先级自动选择路径（详见 [§2.3](#23-上游漂移与离线构建)）：

| 优先级 | 触发条件 | 行为 |
| --- | --- | --- |
| ① 本地归档 | `tools/upstream-cache/raw.tar.gz` 存在 | **完全离线**还原，不访问网络 |
| ② 联网 + 严格比对 | 无归档，或显式 `--no-cache` | 抓取上游，逐文件比对 `tools/upstream-pin.json` |
| ③ 已构建归档 | `--rebuilt-cache-only` | 直接还原打好的 `frontend/`，跳过补丁 |

然后对 `index.html` 注入桌面化改动、按 [§2.4](#24-补丁链顺序) 打完全部补丁，
最后用 `node --check` 做语法自检，并打印四个主分片的 SHA-256 与 `EXPECTED_SHA` 比对。

产物落在 `frontend/`，与发布 exe 内嵌的资源一致。

### index.html 的两处修改

1. **删除 Google Analytics**——移除 `googletagmanager` 脚本与 `google-adsense-account` meta，
   保证运行时不发起任何外部请求。
2. **注入两个引导脚本**（在任何应用脚本之前）：
   - 路径归一化：`/zh/photo-organizer/index.html` → `/zh/photo-organizer`；
   - `<script src="/bridge.js">`：桌面桥接层，把 File System Access API 换成 Tauri IPC。

### 2.3 上游漂移与离线构建

**定位：不跟随上游更新，优先保证「上游一旦改动，本地仍然可用」。**

`tools/upstream-pin.json` 记录一套经过验证的确切字节（15 个分片 + 4 个静态资源 +
4 个路由 HTML，各含 `size` 与完整 `sha256`）。重建时任何不符都会被拒绝——绝不拿未知
版本的字节去打旧补丁。

#### 三条路径

**路径 ① — 本地归档（推荐，完全离线）**

```bash
node tools/rebuild_frontend.js --offline
```

从 `tools/upstream-cache/raw.tar.gz` 还原完整上游快照，逐个比对 pin，然后注入 HTML
并打补丁。**不访问网络**，上游改版、限流、下线都不影响。

归档怎么来（在一次验证通过的联网构建后，只需做一次）：

```bash
node tools/rebuild_frontend.js --no-cache   # 联网重建，落盘原始快照
node tools/cache_frontend.js --force        # 打包归档
```

产出两个文件（均**不提交**，`.gitignore` 已排除）：

| 归档 | 内容 | 体积 |
| --- | --- | --- |
| `tools/upstream-cache/raw.tar.gz` | 完整上游快照：分片 + 静态 + 未注入的原始 HTML | ≈ 550 KB |
| `tools/upstream-cache/rebuilt.tar.gz` | 打完补丁 + 注入后的 frontend/（不含 bridge.js） | ≈ 550 KB |

> `upstream-cache/` 是 `--offline` / `--rebuilt-cache-only` 的**构建依赖**，不是可丢弃的缓存；
> 清理工作区时应保留。

**路径 ② — 联网 + 严格比对（默认兜底）**

```bash
node tools/rebuild_frontend.js --no-cache
```

抓取上游，逐文件比对 pin 的 `size` 与 `sha256`，全部一致才继续。

**路径 ③ — 直接还原已构建产物**

```bash
node tools/rebuild_frontend.js --rebuilt-cache-only
```

用 `rebuilt.tar.gz` 直接铺出 `frontend/`，跳过补丁阶段。

#### 参数一览

| 参数 | 行为 |
| --- | --- |
| （无） | 自动：有归档用归档，否则联网 |
| `--offline` | 强制离线；无归档则报错并说明怎么生成 |
| `--no-cache` | 强制联网抓取，忽略归档 |
| `--skip-fetch` | 复用现有 `frontend/`，只重打补丁（需已有 `.upstream` 原始副本） |
| `--rebuilt-cache-only` | 只从 `rebuilt.tar.gz` 还原 |

#### 上游漂移时的明确报错

分片大小或哈希与 pin 不符时脚本立即中止并给出三个选项（详见脚本输出）：
优先 `--offline` 用归档；要跟新版本才用 `node tools/pin_upstream.js --accept-new`。
**不要**手工改 pin 里的哈希绕过校验。网络不可达时同样给出可操作提示。

#### 确实要跟进上游新版本时

```bash
node tools/pin_upstream.js                # 只检查差异，不改文件
node tools/pin_upstream.js --accept-new   # 接受上游当前字节
```

`--accept-new` 只更新字节指纹，不会让补丁自动适配。上游若改了代码结构，补丁锚点会失配，必须：

1. `node tools/rebuild_frontend.js --no-cache` 用新字节重建；
2. 报锚点失配 → 更新对应 `patch_*.js` 的 `old`/`new`；
3. 核对产物，把新的 SHA-256 写进 `rebuild_frontend.js` 的 `EXPECTED_SHA`；
4. `node tools/cache_frontend.js --force` 重新归档。

#### 复原失败的降级表现

`frontend/` 缺失时 `cargo build` 会**直接失败**（`tauri.conf.json` 的 `frontendDist` 指向
`../frontend`）——刻意为之：宁可构建失败，也不产出一个打不开的 exe。devserver 同理。
所以顺序必须是：先 `rebuild_frontend.js`，再 `cargo build`。

### 2.4 补丁链顺序

`tools/` 下的补丁必须按 `rebuild_frontend.js::applyPatches()` 的固定顺序执行
（**顺序敏感**：后阶段的锚点依赖前阶段的产物）：

| 阶段 | 脚本 | 作用 |
| --- | --- | --- |
| A | `patch_entry_final.js` | 入口分片：删 logo/分享/全屏、⋮ 菜单改抽屉、指南页精简 |
| A | `patch_manual.js` | 手工改动 M1–M3、M5（pud-home 事件、五语言计数键、隐藏悬浮坞） |
| B | `patch_frontend.js` / `patch_followup.js` / `patch_followup2.js` / `patch_round5.js` / `patch_round6.js` / `patch_round10a.js` | 视频四视图、绝对路径、32×32 SAD、系统应用双击、视图重组 |
| C | `patch_manual.js --late` | M4：把 M3 的新键接到渲染点（须在 B 之后） |
| D | `patch_trash.js` | 备份目录改名「临时回收」+ 25 条文案同步 |
| E | `patch_timeline.js` | 时间轴显示全部文件（含视频） |
| F | `patch_remove_vsim.js` | 移除「相似视频」 |
| G | `patch_remove_vblur.js` | 移除「视频低质/模糊」（照片模糊保留） |
| H | `patch_remove_backup.js` | 移除「备份管理」+ 详情缩略图复用 + 重复视频组入口 + 宣传文案同步 |
| I | `patch_video_cover.js` | 视频封面改 Windows Shell；元数据缺失显示「数据异常」 |
| J | `patch_ui_polish.js` | 顶栏贴右 / 清理缓存 / 最近记录删除按钮 |
| K | `patch_ui_compact.js` | 徽标常显 + 标题按钮切紧凑胶囊 |
| L | `patch_ui_autohide.js` | 胶囊默认 + 3 秒无悬停自动收起（只过渡 opacity） |
| M | `patch_brand.js` | 全局文案统一「图片/视频整理」+ 帮助页作者水印 |
| N | `patch_scan_perf.js` | 扫描性能：SHA 按「类型+体积」同组才计算、图片单次整读并复用同一 buffer 解析 EXIF、IndexedDB 成果批量写入并在扫描结束前落盘；Worker 增加 `needSha` 开关 |
| O | `patch_blur_groups.js` | 模糊/低质视图在保留原「模糊/低质」分组的同时新增「模糊」「分辨率过小」「体积异常小/码率过低」三个按标签划分的分组（允许跨组重复，不去重） |
| P | `patch_group_pill.js` | 所有视图的分组标题默认保持透明背景黑字（无胶囊），仅鼠标悬停/键盘聚焦标题时显示橙底白字圆角胶囊与外圈描边；数量/体积说明保留在外部原灰色文本 |
| Q | `patch_expand_collapse.js` | 底部操作栏「清空」后新增「展开所有 / 关闭所有」按钮，仅展开/折叠当前打开视图的分组标签，不影响其他模块已折叠状态；同步补齐 5 套语言文案 |

**必须记住的约束**：

- `patch_manual.js` 分两次调用：M4 修改的行由阶段 B 的 `patch_frontend.js` 生成。
- 阶段 D/E/F/G/H 改的是 i18n 文案、目录名常量与视图结构，阶段 B/C 会重新生成并改写这些位置，
  放最前会被覆盖。
- 阶段 **M 必须排在 H 之后**：H 会改写 `index.html` / `guide/index.html` 的宣传文案，
  先改品牌会被覆盖回去。
- 注入的 Tailwind 任意值类（`transition-[padding]` 等）在站点预构建 CSS 里不存在；
  胶囊的过渡属性用**内联 style** 写死 `opacity`。
- `mustRep(s, from, to, label)` 的 **label 是第 4 个参数**，拼进 `to` 会产出语法错误 → 白屏。
  构建期 `syntaxCheck()` 会用 `node --check` 拦下来。

> 历史中间稿补丁（未参与构建）已移至工作区外的 `待确认/unreferenced-patches/`，
> 不删除、不参与构建，仅供追溯。`verify_anchors.js` 只校验上游原始分片锚点，不依赖它们。

---

## 3. 视频能力：不需要任何外部依赖

视频封面、宽高、时长**全部由 Windows Shell 提供**（`src-tauri/src/shellmedia.rs`，
`IShellItemImageFactory` / `IPropertyStore`），即资源管理器显示视频封面所用的同一套系统 API。

| 能力 | 实现 | 依赖 |
| --- | --- | --- |
| 宽 / 高 / 时长 | `IPropertyStore`（FMTID_Media） | Windows 自带 |
| 封面 JPEG | `IShellItemImageFactory` + GDI+ 编码 | Windows 自带 |
| 精确重复检测 | Rust 内流式 SHA-256 | 无 |
| 视频清晰度（模糊筛选） | 不再计算，`blur` 恒为 `-1.0` | — |

取封面顺序（`video_thumb`）：① 磁盘缓存 `%TEMP%\pudone-thumbs` → ② Windows Shell 封面
→ ③ 拿不到就由前端显示占位图。

> 早期版本内嵌 105 MB 便携 ffmpeg，exe 有 114 MB；实测 Shell 覆盖常见容器后已整体移除，
> exe 降到约 8.65 MB。唯一删减能力是视频的「模糊」筛选，照片不受影响。

---

## 4. 构建 exe

```bash
# 1. 重建前端（必需；离线优先）
node tools/rebuild_frontend.js --offline
# 期望看到四个 ✓ 的 SHA-256 指纹 + 语法自检 ✓

# 2. 构建（无需任何外部依赖）
cd src-tauri
cargo test --release      # 可选
CARGO_TARGET_DIR=target-final cargo build --release
# → src-tauri/target-final/release/File-organization.exe
```

`tauri.conf.json` 中 `bundle.active = false`（不生成安装器），exe 为单文件，可任意改名或
复制到别处双击运行。首次构建约 2–15 分钟（取决于拉 crate），实测干净构建约 2 分钟。

### 主线程栈（`.cargo/config.toml`）

```toml
[target.x86_64-pc-windows-msvc]
rustflags = ["-C", "link-args=/STACK:536870912"]
```

保留 512 MB 主线程栈，防注入型覆盖层软件在深调用链下溢出闪退；只是保留而非提交，无内存代价。

### 发布前核对

- exe 帮助/介绍页「返回首页 →」下方应有且仅有一行水印「由 MadLife77 整合生成」；
  其它页面不得出现。
- 前端分片 SHA-256 见 [§5](#5-产物校验)。
- 预览：点「预览」后用系统默认看图软件打开；在同一视图里再点另一张，应当**复用同一个
  窗口翻过去**，而不是新开一个。翻页顺序必须等于视图顺序（见 §2.4 之后「预览顺序」一节）。

---

## 4.5 预览：视图顺序 + 单窗口翻页
看图软件只接受**单个文件**，翻页时按「文件所在目录」的排序自行遍历，因此直接把它指向
原文件，顺序就是资源管理器顺序，与界面里的「分组 + 组内排序」无关。

实现分两段（`src-tauri/src/main.rs`）：

| 段 | 做法 |
| --- | --- |
| 顺序 | 把当前视图的可见列表做成临时镜像目录 `%TEMP%\pudone-preview\<顺序指纹>\`，硬链接命名 `000001_原名`…；顺序即文件名顺序 |
| 复用 | 记住启动的那个窗口；同视图再预览另一张时不启动进程，改为 `PostMessage(WM_KEYDOWN, VK_LEFT/RIGHT)` 让它原地翻过去 |

细节与约束：

- **目录按顺序指纹命名**：固定目录名在切换视图时要先删旧链接，而看图软件正开着那些文件，
  删除会失败并留下半删状态，翻页就错乱。指纹目录下同一视图重复预览零重建。
- **翻页一次一按**：实测连发会丢键（发 3 次只前进 2 张），所以每按一次都等标题跟上再按下一次。
- **换视图**：文件集合变了，原地翻不到 → 关掉旧窗口再新开一个，保证同一时刻只有一个预览窗口。
- **翻不动**：方向键、翻页键都无效时同样关掉旧窗口重开，不会越点越多。
  少数不把文件名写进标题的看图软件会走这条兜底路径。
- 硬链接跨卷会失败，此时退回复制；镜像目录里超过一天的旧目录会被顺手清掉。

验证（真机，默认查看器 GuoheView）：

| 视图 | 条目 | 首张 | 末张 | 回翻 | 窗口 |
| --- | --- | --- | --- | --- | --- |
| 时间轴 | 9 | `000001_blur1.jpg` | `000009_a3.jpg` | `000002_c2.jpg` | 同一 PID |
| 重复照片 | 3 | `000001_a1.jpg` | `000003_a3.jpg` | `000002_a2.jpg` | 同一 PID |
| 相似照片 | 8 | `000001_a1.jpg` | `000008_c2.jpg` | `000002_a2.jpg` | 同一 PID |
| 模糊/低质 | 9 | `000001_c2.jpg` | `000009_a3.jpg` | `000002_c1.jpg` | 同一 PID |
| 全部照片 | 9 | `000001_blur1.jpg` | `000009_a3.jpg` | `000002_c2.jpg` | 同一 PID |
| 全部文件 | 9 | `000001_blur1.jpg` | `000009_a3.jpg` | `000002_c2.jpg` | 同一 PID |

重复视频 / 全部视频两视图共用同一条 `onOpen` 通路，测试集里没有视频，故条目数为 0；
有视频时行为与上表一致（视频同样走系统默认播放器）。

> **关于 CI**：本仓库不再包含 GitHub Actions。上游 `pudone.com` 每次重新部署都会让
> `tools/upstream-pin.json` 里钉住的哈希变成 404，云端无法重建 `frontend/`（该目录是版权资源，
> 不入库），于是构建必然失败。此前的 workflow 用 `continue-on-error` 把失败降级成「跳过」，
> 结果是**每次都显示绿色但从未真正编译**（见 `.github` 删除前的运行记录：5 次运行里
> `构建 exe` 步骤 4 次 skipped、1 次 cancelled）。
> 发布二进制一直是在本机构建后上传 Release，CI 没有承担过这条职责，因此移除。
> 需要校验代码时在本机跑 `cargo test --release`（6 个用例，覆盖文件操作与预览顺序）。

---

## 5. 产物校验

### 前端分片（`rebuild_frontend.js` 自动比对 `EXPECTED_SHA`）

| 文件 | 字节数 | SHA-256 |
| --- | --- | --- |
| `frontend/assets/index-CfLTES7r.js` | 1,061,375 | `f92e5033113721a45fca62e4d22cd1e03dd11fdbbc200280e27b941ab7ad095d` |
| `frontend/assets/index-Rt5cYZTs.js` | 83,805 | `2d6221b81f8133b9885827d7deb04a084bf4cc5ed3e5b0b79a3425e7a27b7576` |
| `frontend/assets/ToolPageWrapper-9hNFy47P.js` | 9,505 | `899a35d84136491add599f67e76fcc35376857d0d2a622e42c93eea36c3d5ebf` |
| `frontend/assets/photo-organizer-DfUVYpOH.js` | 4,390 | `97fcac04fcd71f0dd9a3cbd9c0e45466a4a80a6dfb2a43cd0665d86cb09559fb` |
| `frontend/assets/worker-7Giz_yFW.js` | 1,388 | `b24e8e983c91ba5eed42ec6a09474a5190a53f946e4a178b191079bdb8b4c264` |

上游原始分片（打补丁前）的完整清单见 `tools/upstream-pin.json`。

### 最终 exe

| 构建方式 | 实测体积 | 说明 |
| --- | --- | --- |
| 默认 | **约 8.65 MB** | 2026-12-01 用 rustc 1.100.1 干净构建实测 |
| （历史）内嵌 ffmpeg | 114,109,952 B | 2026-11-29 实测；ffmpeg 已整体移除 |

> **exe 不做字节级复现**：Rust 构建含时间戳与路径，体积和哈希会随工具链版本、构建目录浮动。
> **严格校验点是上面四个前端分片的 SHA-256**——只要它们匹配，前端功能就与原始产物一致。

---

## 6. devserver：不装 Rust 也能验前端

devserver 实现与 Tauri 命令完全相同的命令集，只是走 HTTP 而非 IPC。

```bash
cd devserver
python make_testphotos.py       # 可选，生成测试照片（需 Python 3 + Pillow）
node server.js                  # 默认 8377 端口，静态目录 ../frontend
# 浏览器打开 http://127.0.0.1:8377/zh/photo-organizer
```

前置：`frontend/` 必须存在（先跑 §2）。自定义目录与端口：`node server.js D:\some\photos 9000`。

| 文件 | 用途 |
| --- | --- |
| `devserver/server.js` | 静态托管 + 同一套命令的 HTTP 实现 |
| `devserver/cdp-eval.js` | 通过 CDP 对运行中的 exe 驱动页面求值（调试/自动化） |
| `devserver/make_testphotos.py` | 生成测试照片集 |
| `devserver/testphotos/` | （生成物，已 gitignore，可再生成） |

---

## 7. 测试与环境变量

```bash
cd src-tauri && cargo test --release
node tools/verify_anchors.js <上游原始入口分片>   # 换上游版本后先跑
```

单测覆盖：`list_dir`/`stat_file`/`read_file_range` 往返、写/截断/复制/移动/删除、
`thumb_cache_key` 随路径/体积/时间变化、`analyze` 对不存在文件报错。

| 环境变量 | 作用 |
| --- | --- |
| `PUD_AUTO_PICK=<目录>` | 点「选择照片文件夹」时跳过对话框（自动化验收） |
| `PUD_DATA_DIR=<目录>` | 覆盖 WebView2 数据目录 |
| `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223` | 开 CDP 调试端口 |

---

## 8. 常见问题

**`cargo build` 报找不到 `frontend` 目录** — 先执行 §2（有归档加 `--offline`）。

**上游出了新版 / 网站打不开 / 断网，还能构建吗？** — 能，见 §2.3。只要保留
`tools/upstream-cache/raw.tar.gz`，`--offline` 就能完全离线重建。

**报「上游资源与 pin 不符」** — 刻意的拒绝，不是 bug。优先 `--offline` 用归档；
确实要跟新版本再用 `pin_upstream.js --accept-new`。不要手工改 pin 哈希绕过校验。

**报 `--offline 需要 tools/upstream-cache/raw.tar.gz`** — 归档未生成或不在这台机器上
（`.gitignore` 排除）。在任一可联网机器上跑一次 `rebuild_frontend.js` +
`cache_frontend.js --force`，把 `tools/upstream-cache/` 复制过来。

**报补丁「命中 0 次 / 命中 2 次」** — 上游分片变了，锚点不再唯一。先跑
`verify_anchors.js` 定位，再更新对应补丁脚本。

**网络通但 fetch 失败 / 很慢** — `http_get.js`（node:https，强制 IPv4 + 重试）按
`HTTPS_PROXY` → 本机常见代理端口 → 直连 依次探测；实测直连单文件 200 秒、走代理 0.3 秒。
知道代理地址就直接 `HTTPS_PROXY=http://127.0.0.1:7897 node tools/rebuild_frontend.js`。
`NO_PROXY=1` 强制不走代理。建议无论如何都生成一次归档。

**视频不显示 / 无缩略图** — 封面来自 Windows Shell，不依赖外部解码器。先在资源管理器
确认该文件能否显示缩略图；显示不出来时本程序同样显示占位图，重复检测仍正常。

**双击后闪退（装有游戏加加/GamePP 等覆盖层软件）** — 已内置两道防线（512 MB 主线程栈 +
`hookguard.rs` IPC 对象遮蔽）。排查：① 完全退出 GamePP（含托盘与后台服务）后重试；
② 重启电脑清掉卡死的钩子；③ 仍不行再临时移走 `.cargo/config.toml` 排除栈设置影响。

---

由 **MadLife77** 制作。
