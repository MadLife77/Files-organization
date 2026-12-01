# File-organization · 图片/视频整理桌面版

一个 Windows 桌面程序，用来快速找出文件夹里**重复、相似、模糊、体积过大**的图片和视频，勾选后一键清理。

全部处理都在本机完成，不上传任何内容，断网也能用。

- **单文件 exe**，双击即用，无需安装（WebView2 为 Windows 10/11 自带）
- **删除走系统回收站**，随时可还原，不会误删
- **不上传、不联网**，隐私无忧

---

## 下载与安装

前往 [Releases](https://github.com/MadLife77/File-organization/releases) 页面下载最新版本：

| 文件 | 说明 |
| --- | --- |
| `File-organization-v1.0-win64.zip` | 压缩包，解压后运行（推荐） |
| `File-organization.exe` | 可直接运行的单文件 |

解压后**双击 `File-organization.exe`** 即可，无需安装、无需配置。

> 系统要求：Windows 10 / 11（64 位）。首次启动如遇 SmartScreen 提示，点「更多信息 → 仍要运行」即可。

---

## 怎么用

1. **选择文件夹** — 点「📂 选择照片文件夹」，选一个要清理的目录，扫描立即开始，边扫边显示。
2. **逐个视图筛查** — 左侧切换视图，每个视图都支持排序和筛选：

   | 视图 | 找什么 |
   | --- | --- |
   | **精确重复** | 字节完全相同（SHA-256 一致）的文件 |
   | **相似** | 看起来像但不完全相同：连拍、轻微裁剪、修图 |
   | **模糊 / 低质** | 失焦、手抖、分辨率过小的图片 |
   | **全部文件** | 按体积排序，快速揪出占空间的大文件 |
   | **时间轴** | 按拍摄/修改时间浏览全部内容 |

3. **勾选要清理的** — 单击勾选，Shift 连选，或直接拖拽框选。重复组和相似组里可以点
   「保留这张，删其余」一键选中其余全部。
4. **确认删除** — 点「删除所选」，确认张数与总体积后执行。文件**进入系统回收站**，
   发现删错随时还原。

**小技巧**

- **双击**任意缩略图，用系统默认应用打开（视频交给你的播放器）
- 顶部筛选栏可按**文件名 / 体积 / 日期 / 扩展名**缩小范围
- 二次扫描很快：分析结果按「路径 + 体积 + 修改时间」缓存，只处理变更的文件

---

## 功能一览

- 图片与视频的重复检测（SHA-256）
- 相似图片聚类（8×8 dHash 汉明距离，阈值可调）
- 模糊/低质图片识别（拉普拉斯方差，阈值可调）
- 时间轴浏览、多维筛选与排序
- 单击勾选 / Shift 连选 / 拖拽框选
- 批量重命名、CSV 导出
- 五语言界面（中 / 繁 / 英 / 日 / 西）
- 视频封面与元数据由 Windows 系统提供，**不需要任何外部解码器**

---

## 从源码构建

需要：[Rust](https://rustup.rs/)（stable-msvc）、MSVC 生成工具 + Windows SDK、[Node.js](https://nodejs.org/) ≥ 18。

```bash
git clone https://github.com/MadLife77/File-organization.git
cd File-organization

# 1. 准备前端资源（本仓库不包含，需先重建）
node tools/rebuild_frontend.js --offline

# 2. 构建
cd src-tauri
CARGO_TARGET_DIR=target-final cargo build --release
# → src-tauri/target-final/release/File-organization.exe
```

构建细节、依赖版本、产物校验、开发服务器与排错：**[BUILD.md](BUILD.md)**。

> 如果 `--offline` 提示缺少归档，改用 `node tools/rebuild_frontend.js`（需联网）。

---

## 技术架构

| 层 | 实现 | 说明 |
| --- | --- | --- |
| 界面 / 视图 / 交互 | WebView2 内运行的前端 | 与在线版同一套引擎 |
| 图片算法（哈希 / 聚类 / 清晰度） | 前端 Web Worker | 放在前端是为了让分组结果与在线版完全一致 |
| 视频封面与元数据 | **Rust**（`shellmedia.rs`） | Windows Shell 同一套 API，无需 ffmpeg |
| 视频重复检测 | **Rust**（`video.rs`） | 流式 SHA-256，大文件不占内存 |
| 文件系统操作 | **Rust**（`main.rs`） | 13 个命令；删除走 `SHFileOperationW` 进回收站，字节不经过 JS |
| 浏览器 API 桥接 | `src-desktop/bridge.js` | 把 File System Access API 翻译成 Tauri IPC |

**性能设计**：`getFile()` 是懒加载代理——扫描阶段只读目录元数据，字节仅在真正分析时读取一次；
EXIF 只读文件头部几十 KB。上万张照片也不卡。

### 兼容性处理

部分注入型覆盖层软件（如游戏加加 / GamePP）会干扰窗口初始化。程序启动最早期抢先创建相关
IPC 对象名，并保留 512 MB 主线程栈（`.cargo/config.toml`），可在该环境下正常启动。

---

## 目录结构

```
File-organization/
├── src-tauri/                   # Rust 工程
│   ├── src/main.rs              # Tauri 命令 + 单元测试
│   ├── src/video.rs             # 视频分析（流式 SHA-256 + Shell 元数据）
│   ├── src/shellmedia.rs        # Windows Shell 封面/属性读取
│   ├── src/hookguard.rs         # 兼容性：IPC 对象遮蔽
│   └── icons/
├── src-desktop/bridge.js        # 桌面桥接层
├── frontend/                    # 前端资源（构建时由 tools/ 重建生成）
├── tools/                       # 前端重建与补丁脚本
│   ├── rebuild_frontend.js      # 重建入口
│   ├── upstream-pin.json        # 资源版本指纹
│   └── patch_*.js               # 补丁链（顺序敏感，见 BUILD.md）
├── devserver/                   # 无 Rust 环境下的前端调试服务器
├── BUILD.md                     # 构建权威文档
└── README.md                    # 本文件
```

---

## 常见问题

**双击没反应 / 闪退？**
确认是 64 位 Windows 10 或 11。若装有游戏加速器或覆盖层软件，先完全退出它（含托盘与后台服务）再试。

**某个视频没有封面？**
封面由 Windows 系统生成。在资源管理器里看看它能否显示缩略图——显示不出来时本程序同样显示占位图，
但重复检测仍然正常。

**删除的文件去哪了？**
在 Windows 回收站里，打开即可还原。

**扫描很慢？**
首次扫描需要分析每个文件；二次扫描只处理新增或变更的文件，会快很多。

**支持哪些格式？**
图片：JPG、PNG、WebP、GIF、AVIF、BMP（TIFF/HEIC 会列出信息但可能无法生成缩略图）。
视频：MP4、MKV、MOV、WebM 等常见容器。

---

## 反馈

发现 Bug 或有功能建议，欢迎在 [Issues](https://github.com/MadLife77/File-organization/issues) 提出。

---

由 **MadLife77** 制作。
