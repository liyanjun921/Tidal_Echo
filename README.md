# Émoi 页面美化包

| 下载 | 页面风格 |
| --- | --- |
| [伪 2D v45](packages/EMOI-pseudo-2d-v45.zip?raw=true) | 奶油白、奶油蓝的房间场景。首页、书房、我的世界和娱乐室保留物件入口、点击拉近和天气切换。 |
| [平面玻璃 v46](packages/EMOI-flat-glass-v46.zip?raw=true) | 雨窗背景、磨砂玻璃卡片与气泡。首页、书房、我的世界和娱乐室使用平面布局。 |

两个包分别完整包含相应版本的前端补丁、安装说明和授权文件。安装时选一个。两版的艺术模式消息沿用项目已有的聊天、记忆和 AI 配置。

## 安装

用 `EMOI-Codex-Handoff.zip` 对应的 v40 项目作为底版。GitHub 上 Tidal_Echo 的 `main` 缺少 v40 的部分前端文件，直接应用会在检查步骤报错。请先在部署副本里试装。

下载并解压所选 ZIP，在现有项目根目录执行，将 `PATCH` 设为实际的绝对路径。

```sh
PATCH=/path/to/extracted/theme.patch
git apply --check "$PATCH" && git apply "$PATCH"
```

补丁只会修改项目的 `web/`。检查通过并应用后，沿用现有发布流程更新前端。PWA 会通过新的缓存版本加载美化包。仓库里没有自动部署流程。

## 回退或更换风格

在已应用补丁的项目根目录执行。要更换风格时，回退后再应用另一个包。

```sh
git apply --reverse --check "$PATCH" && git apply --reverse "$PATCH"
```

## 校验下载

在本包仓库根目录运行 `sha256sum --check SHA256SUMS`，或用 [SHA256SUMS](SHA256SUMS) 核对单个 ZIP。
