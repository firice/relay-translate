# 译站 Relay

[![build](https://github.com/firice/relay-translate/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/firice/relay-translate/actions/workflows/docker-publish.yml)
[![stars](https://img.shields.io/github/stars/firice/relay-translate?style=flat-square&color=4f8cff&label=stars&v=2)](https://github.com/firice/relay-translate/stargazers)
[![forks](https://img.shields.io/github/forks/firice/relay-translate?style=flat-square&color=8b5cf6&label=forks&v=2)](https://github.com/firice/relay-translate/forks)
[![issues](https://img.shields.io/github/issues/firice/relay-translate?style=flat-square&label=issues&v=2)](https://github.com/firice/relay-translate/issues)
[![last commit](https://img.shields.io/github/last-commit/firice/relay-translate?style=flat-square&label=last%20commit&v=3)](https://github.com/firice/relay-translate/commits)
[![license](https://img.shields.io/github/license/firice/relay-translate?style=flat-square&color=34d399)](LICENSE)
[![image](https://img.shields.io/badge/ghcr.io-image-4f8cff?style=flat-square&logo=docker&logoColor=white)](https://github.com/firice/relay-translate/pkgs/container/relay-translate)
[![platform](https://img.shields.io/badge/platform-amd64%20%7C%20arm64-lightgrey?style=flat-square)](https://github.com/firice/relay-translate/pkgs/container/relay-translate)
[![linux.do](https://img.shields.io/badge/community-linux.do-0f172a?style=flat-square)](https://linux.do)

不用申请 Key 的翻译接口。几路引擎自动切换，同时支持 **OpenAI 协议** 和 **DeepLX / DeepL 协议**，陪读蛙、沉浸式翻译、Pot 填上地址就能用。

![译站 Relay](docs/demo.png)

## 跑起来

```bash
docker compose up -d
```

打开 <http://localhost:3100> 就能用。

也可以直接拉打包好的镜像：

```bash
IMAGE_OWNER=firice docker compose -f docker-compose.ghcr.yml up -d
```

> 镜像默认私有，先 `docker login ghcr.io`，或在 GitHub 的 Packages 设置里改成 Public。

不想用 Docker，装好 Node.js 20+ 跑 `node server.js` 也行。

## 填到哪里

| 客户端 | 怎么填 |
|---|---|
| 陪读蛙 readfrog | 服务选 DeepLX，地址 `http://你的地址:3100/translate`；或选 OpenAI 兼容，BaseURL 填 `.../v1` |
| 沉浸式翻译 | 同上，DeepLX 或 OpenAI 都行 |
| Pot / KISS / Bob | DeepL 自定义接口 `http://你的地址:3100/v2/translate`，密钥随便填 |
| NextChat / LobeChat | OpenAI 接口，BaseURL `http://你的地址:3100/v1` |

## 输出长这样

纯文本、HTML 标签、长段落都能处理，原文不会外泄。

![翻译结果](docs/result.png)

想要多个引擎的结果对比着看，页面上有个「多渠道对比」：

![多渠道对比](docs/multi-channel.png)

## 换个模型

默认用模型列表里的第一个，列表会跟着上游变，不用管版本。想看有哪些：`GET /v1/models`；想指定就把 id 填进客户端的「模型」。

![选择模型](docs/models.png)

## 可以调的几个

写在 `docker-compose.yml` 里，一般用不上：

| 设置 | 作用 |
|---|---|
| `ACCESS_TOKEN` | 设了之后要带令牌才能调，留空就是公开的 |
| `DEFAULT_TARGET_LANG` | 没指定语言时的默认目标语言，默认简体中文 |
| `HOST_PORT` | 宿主机端口（ghcr 版 compose），默认 3100 |

## 说明

- 用的是各家公开的免费通道，**没有 SLA**，偶尔某个引擎抽风会自动换下一个，不用管。
- 不记录原文，也不记录访问者 IP。
- 仅供个人学习自用，请遵守各上游服务的条款。

## Star 曲线

<a href="https://www.star-history.com/#firice/relay-translate&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=firice/relay-translate&type=Date&theme=dark">
    <img src="https://api.star-history.com/svg?repos=firice/relay-translate&type=Date" alt="relay-translate 的 Star 数量变化">
  </picture>
</a>

## 致谢

感谢 [LINUX DO](https://linux.do) 社区 —— 项目的想法、测试和反馈都来自那里的讨论。

## 免责

本项目只做协议转换，译文由第三方服务提供，作者不对内容准确性负责。如相关权利方有异议，删除对应渠道即可。

## 许可证

MIT License，可自由使用、修改、商用，保留版权声明即可。详见 [LICENSE](LICENSE)。
