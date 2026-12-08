## 下载

- **Windows（安装包，内置原生任务栏歌词组件）**：[Folia-Setup-{{VERSION}}.exe](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/Folia-Setup-{{VERSION}}.exe)
- **macOS（Apple Silicon）**：[Folia-{{VERSION}}-arm64.dmg](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/Folia-{{VERSION}}-arm64.dmg)
- **macOS（Intel）**：[Folia-{{VERSION}}-x64.dmg](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/Folia-{{VERSION}}-x64.dmg)
- **Debian / Ubuntu（x64）**：[folia-major-{{VERSION}}-linux-amd64.deb](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/folia-major-{{VERSION}}-linux-amd64.deb)
- **Fedora / openSUSE（x64）**：[folia-major-{{VERSION}}-linux-x86_64.rpm](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/folia-major-{{VERSION}}-linux-x86_64.rpm)
- **其他 Linux 发行版（x64）**：[folia-major-{{VERSION}}-linux-x64.tar.gz](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/folia-major-{{VERSION}}-linux-x64.tar.gz)
- **Debian / Ubuntu（ARM64）**：[folia-major-{{VERSION}}-linux-arm64.deb](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/folia-major-{{VERSION}}-linux-arm64.deb)
- **Fedora / openSUSE（ARM64）**：[folia-major-{{VERSION}}-linux-aarch64.rpm](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/folia-major-{{VERSION}}-linux-aarch64.rpm)
- **其他 Linux 发行版（ARM64）**：[folia-major-{{VERSION}}-linux-arm64.tar.gz](https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/folia-major-{{VERSION}}-linux-arm64.tar.gz)

> macOS 打开时如提示“应用已损坏”，通常是未签名 / 未公证导致的 Gatekeeper 拦截，解决办法见 [macOS 提示处理说明]({{MACOS_UNSIGNED_HELP_URL}})。

## 更新说明（自 v0.7.29-mod 以来）

### ✨ 新增功能
- **Windows 10/11 原生任务栏歌词深度集成**（可在「设置 → 桌面 → Windows 任务栏歌词」一键开关，无需开启 Stage API 或二次联网搜词）：
  - 基于 Rust + Direct2D / DirectWrite 原生渲染，通过 `--folia-ipc` 直连 Folia 实时播放时钟、已解析的逐字/音节歌词、翻译与本地/在线专辑封面，支持所有音源（含本地无损文件、B 站、Navidrome、HiFi WASAPI 独占等）。
  - **Lyricon 风格双色莫奈渐变 + 15% 宽羽化逐字扫光**，自动根据封面提取双主色并自适应深浅色任务栏，亦内置经典原生（纯白/纯黑）、动态极光流光、Material You 莫奈色系与自定义十六进制配色。
  - **开始菜单专辑封面覆盖模式**：可将专辑封面无缝贴合在 Windows 开始菜单图标上，提供独立的封面鼠标穿透开关（开启时点击直接打开开始菜单；关闭后可直接左键拖拽微调位置、滚轮缩放尺寸），也可切至歌词左侧或隐藏。
  - **高度自由的独立开关**：支持文字居中/左对齐/右对齐、双语对照翻译、翻译行独立配色/流光/同步扫光、歌词条鼠标穿透，设置页与系统托盘菜单实时双向同步。
  - 独立通用版插件已同步开源至 [nuclearmilk/taskbar-lyrics](https://github.com/nuclearmilk/taskbar-lyrics)，可供其他音乐软件使用。

### 🚀 合并上游 v0.8.2+ 核心更新
- 完整同步上游 `chthollyphile/folia-major` 至 `v0.8.2+`（480 个提交），桌面运行环境升级至 **Electron 43.8.13**。
- 引入 **Folium 2.0 内置音源模组架构**（网易云、QQ 音乐、酷狗、波点、YouTube Music、Spotify、Apple Music、飞牛音乐、洛雪音源）与模组市场 GitHub Release 直装更新。
- 上线全新 **Folia 聚合歌单**、全量设置导入导出与恢复默认、音量解除静音同步、云阶歌词布局性能缓存及 Electron 43 本地目录句柄自动恢复。

### 🔧 魔改保留与修复
- **旧版混合收藏夹无损迁移与补迁**：自动将 `v0.7.29-mod` 保存在 `api_cache` 中的跨平台混合曲目（`custom_playlist_track_*`，含网易云 / B 站 / QQ 等）完整迁移至新版「Folia 聚合歌单」，并兼容旧记录 `album.picUrl` 封面显示。
- **哔哩哔哩（Bilibili）音视频与分P播放**：完整保留扫码登录、收藏夹、多 P 切换、防盗链 Referer 注入与跨域媒体策略。
- **播放与歌词加速**：保留音频优先起播与缓存复用，并将网易云歌词与副歌区段并行拉取优化移植至新版 `sources/netease`。
- **独立仓库更新与帮助链接**：将帮助页项目链接、AI 帮助提示、登录诊断提 Issue、更新检查源及官方 CI 构建识别全部切换为 `nuclearmilk/folia-mod`，屏蔽原版网盘误导入口。
