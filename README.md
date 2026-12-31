# SoulStage

互动式陪伴型AI Agents框架。本项目为科研实验项目，未经许可不可挪用。

![SoulStage 海风小镇的小吃街，角色大肥鱼和千千大小姐站在店铺前](./docs/soulstage-preview.png)

## 启动

### 桌面版

在 [官方 Releases](https://github.com/Aquarids/open-soul-stage/releases) 的 **Assets** 中下载。Windows x64 选择 `Setup` 安装版或 `Portable` 免安装版。Mac 的 Apple 芯片选 `arm64`，Intel 芯片选 `x64`。打开 DMG 后，将 SoulStage 拖入「应用程序」。

Windows 双击安装包默认仅为当前用户安装。需要为所有用户安装或更新全机安装时，右键点击安装包，选择「以管理员身份运行」。

**首次打开**　Windows 版未签名，Mac 版仅有本地签名，未经 Apple 公证。只在确认文件来自官方发布页且未被篡改时继续。可将下载文件的 SHA-256 与同一版本的 `SHA256SUMS.txt` 对照。

- **Windows** 若 SmartScreen 提示「Windows 已保护你的电脑」，点击「更多信息」，再选「仍要运行」。如果没有该选项，请勿关闭安全防护，可改用 Docker 版。[微软说明](https://learn.microsoft.com/zh-cn/windows/apps/package-and-deploy/smartscreen-reputation)
- **macOS** 若提示无法验证开发者，先尝试从「应用程序」打开一次，然后进入「系统设置 → 隐私与安全性」，在「安全性」下点击「仍要打开」并确认。[Apple 说明](https://support.apple.com/zh-cn/102445)

若系统明确报告恶意软件、文件损坏或校验值不一致，请停止运行并重新核实来源。

关闭窗口后，SoulStage 会继续在后台运行。要完全停止，请在托盘菜单选择「退出 SoulStage」。

首次使用某项功能时会联网下载所需工具。可在「设置 → 创意工坊 → 运行环境」查看状态、提前安装或重试。桌面存档独立于 Docker，可从托盘打开数据目录。

### Docker

在项目根目录执行以下命令。部署后清理本项目的旧构建缓存，保留数据卷。

```sh
sh deploy.sh
```

## 首次使用

使用 DeepSeek 时，选择 Flash 或 V4 Pro，填写 API Key，测试并保存管理模型。点击「沿用 DeepSeek 配置，继续配置对话模型」，再测试并保存即可。思考模式可在「高级设置」中调整。

1. 打开桌面版或 [Docker 工作台](http://127.0.0.1:3322/)，配置「天理 → 管理模型」和「灵魂 → 对话模型」，测试通过后保存。配音、生图等模型按需开启。
2. 在[通讯录](http://127.0.0.1:3322/characters)点击「认识新伙伴」自己填写设定，或选择「从市场导入」，搜索角色后点「导入到通讯录」。
3. 在[世界设置](http://127.0.0.1:3322/world?panel=settings)的「故事演绎」中，可选择自主叙事，或从市场安装故事和配套世界。选好故事后点击「应用叙事设置」，再开启自主活动。关闭页面后仍会调用模型。

## 直播互动

**只播画面和声音**　打开「直播 → 画面直播」，选择角色，开启「自主思考」和配音。在 B 站直播中心获取推流地址和串流密钥，填入后点击「开始公开推流」。无需安装互动包、申请开发者项目或用 OBS 录屏。直播期间保持导播页在前台。「仅启动导播」只在本机运行，适合预览或使用 OBS 采集。

**弹幕互动（可选）**　在创意工坊安装「B 站直播互动」，展开「弹幕互动」单独连接。纯本地直连需要自己的[直播开放平台项目](https://open-live.bilibili.com/)、事件权限和主播身份码。也可以在本机环境变量中预设 `SOULSTAGE_BILIBILI_APP_ID`、`SOULSTAGE_BILIBILI_ACCESS_KEY_ID` 和 `SOULSTAGE_BILIBILI_ACCESS_KEY_SECRET`，重启后只需填写主播身份码。不要把密钥提交到仓库或打进安装包。

「模拟试演」可测试弹幕、送礼和 SC，不对外推流。入选消息会发给对话模型。自主思考与世界同步，结束导播后世界可继续活动并消耗模型额度。

## 安装内容

工作台默认连接 GitHub 上的 [SoulStage 官方市场](https://github.com/Aquarids/soul-stage-market)。在「设置 → 创意工坊」选择分类，点击「从市场导入」搜索单个包，或点击「一键安装 / 更新」同步该分类的全部官方包及依赖。对话中也可以从「互动」菜单和衣橱直接导入。

大肥鱼和积木皮肤默认只带原装女仆。其他穿搭从「服装」和「配饰」按需安装。想一次装齐，在「整合包」选择「大肥鱼完整版」，安装后到「本地已安装」选择已有角色加入衣橱，也可以新建角色。

- 打开[创意工坊](http://127.0.0.1:3322/settings/workshop)，进入「在线目录」并点击「刷新列表」。可按名称、作者、标签、ID 或版本搜索，也可切换到其他公开 GitHub 仓库和分支。
- 在「本地已安装」启停或配置技能、将角色加入通讯录、按所属世界查看场景。本地安装世界时可同时选择世界包及其配套场景文件。安装分片包时，同时选择 `manifest.json` 和所有分片。
- 单项基础补丁在工坊安装。在[基础能力](http://127.0.0.1:3322/settings/checkpoints)切换或导出完整版本。切换版本会保留角色数据和工坊技能。

分享角色请使用工坊导出。通讯录备份包含对话和记忆，请勿公开。

## 升级

桌面版请先从托盘退出，再安装新版。请保留数据目录。

Docker 先停止服务并备份 `profiles` 和 `checkpoints` 两个数据卷。更新工作台后运行 `sh deploy.sh`，再在设置里更新官方包。新增基础能力默认使用内置实现。切换基础补丁不会回退数据库。

停止服务用 `docker compose down`。请保留数据卷。

## 自行打包

使用 Node.js 24，在 `desktop` 目录运行 `npm ci`。Windows 运行 `npm run dist:win`。Mac 运行 `npm run dist:mac`，可追加 `-- x64` 或 `-- arm64`。成品在 `artifacts/desktop/`。也可在 GitHub Actions 运行 Desktop。

## 引用

如果 SoulStage 对你有用，欢迎引用[我们的论文](https://arxiv.org/abs/2612.47907)。

```bibtex
@article{wang2026soulstage,
  title         = {SoulStage: Interactive AI Companions in a Simulated Society},
  author        = {Zhaoqi Wang and Zijian Zhang and Jiamou Liu},
  journal={arXiv preprint arXiv:2612.47907},
  year={2026}
}
```

[MIT License](LICENSE)
