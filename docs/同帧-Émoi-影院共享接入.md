# 同帧与 Émoi 影院共享接入

状态：开发分支接口约定；未部署生产环境。

## 唯一数据源

Émoi 容器内运行固定版本的 Open Watch Cinema。它使用同一份持久化数据目录和 SQLite 数据库。同帧与 Émoi 影院都必须通过 Émoi 的影院桥接 API 访问这套运行时，不要在同帧浏览器中另建第二份房间数据库或笔记数据库。

- Émoi 页面使用现有 owner 身份。
- 同帧使用单独签发的影院访问令牌。
- 同帧不得保存或发送完整的 `RELAY_SECRET`。
- 影院访问令牌只通过 `Authorization: Bearer <token>` 请求头发送，不放进 URL、查询参数或日志。
- 影院访问令牌可以撤销，并绑定到一个精确的、已加入 CORS 白名单的 Origin；其他网站即使拿到令牌也不能通过浏览器调用。当前允许的 scope 是 `cinema:read` 与 `cinema:write`，有效期由服务端限制在 60 秒至 24 小时。

## API 根地址

将 `EMOI_ORIGIN` 设置为 Émoi 对外 HTTPS 源站，不包含尾部斜线。当前 Compose 默认将 relay 挂载在 `/relay`：

```text
${EMOI_ORIGIN}/relay/emoi/cinema
```

同帧网页的精确 Origin 必须在 Émoi 的 `RELAY_ALLOW_ORIGINS` 中。不能使用通配符。

### 签发访问令牌

仅在 Émoi 已登录的 owner 会话中调用：

```http
POST /relay/emoi/cinema/access-tokens
Authorization: Bearer <owner-secret>
Content-Type: application/json

{"label":"同帧","origin":"https://xlc-cinema-web.uzhem20.chatgpt.site","scopes":["cinema:read","cinema:write"],"ttl_seconds":43200}
```

令牌只在创建响应中返回一次。列表接口不会再次返回明文令牌。丢失时撤销旧令牌并重新签发。

### 访问共享影院

```http
GET /relay/emoi/cinema/status
Authorization: Bearer <cinema-token>

GET /relay/emoi/cinema/api/media
Authorization: Bearer <cinema-token>

GET /relay/emoi/cinema/api/rooms
Authorization: Bearer <cinema-token>
```

其余运行时 API 放在 `/api/` 下，并经过服务端路径白名单。写操作需要 `cinema:write`。删除影片、房间等破坏性 DELETE 操作仍仅允许 owner 凭据。

## 播放器资源与 Range

HTML `video` 和 `track` 元素不能可靠地附加自定义 Authorization 请求头，因此不能把 scoped token 放在视频 URL 查询参数里。应先用 scoped token 申请短期、只读、单资源签名地址：

```http
POST /relay/emoi/cinema/resource-tickets
Authorization: Bearer <cinema-token>
Content-Type: application/json

{"path":"media/<24位小写十六进制 media id>/stream"}
```

字幕轨使用：

```json
{"path":"media/<media id>/subtitles/<track id>"}
```

响应中的 `url` 是相对于 Émoi 源站的路径，可用 `new URL(url, EMOI_ORIGIN)` 转为完整地址。签名地址仅允许影片流和字幕轨，默认有效 6 小时；服务端继续转发 HTTP Range / If-Range，播放器可正常拖动进度。不要自行拼接签名或修改 URL。

## 实时事件

事件流使用：

```http
GET /relay/emoi/cinema/api/events
Authorization: Bearer <cinema-token>
```

浏览器端使用 `fetch` + `ReadableStream` 读取 SSE，不使用原生 `EventSource`，因为原生 EventSource 无法设置 Authorization 请求头。断线后重新连接，再通过房间和笔记读取接口补齐状态；不要把本地 UI 缓存当成权威数据。

## 影片导入与隐私

同帧本地选中的原片不会因读取片库或打开房间而自动上传。只有用户明确选择“导入到共享片库”后，才允许上传到 Émoi 私有持久卷：

- `PUT /relay/emoi/cinema/uploads/<uuid>`：按分片上传，带 `x-cinema-name`、`x-cinema-size`、`x-cinema-offset`。
- 单个分片最大 8 MiB；当前 UI 建议每片 4 MiB。
- `POST /relay/emoi/cinema/uploads/<uuid>/finish`：完成导入并触发片库扫描。
- 支持 MP4、M4V、WebM、MOV、MKV，单片最大 12 GiB。

上传必须由用户主动确认；不得后台自动扫描、上传用户设备中的其他文件。未上传的本地影片只能在当前设备播放，不能假装其他设备也能访问原片。

## 必须双向验证

1. 在同帧新增一条房间留言，Émoi 重新读取同一房间后能看到。
2. 在 Émoi 写入一条小本本记录，同帧重新读取后能看到。
3. 两边分别修改不同字段时都保留；同一字段发生并发修改时显示服务端冲突，不静默覆盖。
4. 在一边结束房间后，另一边显示只读归档。
5. 同帧通过签名地址播放影片，拖动进度时 Range 请求正常。
6. 令牌过期或撤销后，API 请求失败；旧签名资源地址最多保留到自身过期时间。
7. 验证断网重连后房间消息、小本本版本和进度不会重复或丢失。

以上只定义共享接入契约，不代表同帧 ChatGPT Site 前端已经接入。该 Site 的页面源码不在当前 Git 仓库，仍需单独恢复或重建后才能完成真实双向联调。

## 2026-12-10 续开发验收补充

同帧实际源码已恢复并修改，保存在 Sites 第 6 版草稿（源码提交 `1e57249a6cf67048268d414eb1a2ba20da74e064`）。没有发布。原来文档中「缺少同帧源码」的限制已解除。

- 所有访问令牌管理端点仅接受 owner Bearer 请求头；影院令牌与 URL 查询参数均不能管理令牌。
- 资源票据签名包含令牌记录 ID，资源请求再次检查令牌撤销、到期及精确来源。没有把影院令牌或主密钥放入视频 URL。
- 浏览器共用 `cinema-bridge.js` 的签名缓存、提前 5 分钟续期、播放位置恢复及清理逻辑；字幕按轨 ID 切换，选中后再申请地址。
- 原生小本本存于 `cinema/影院记录/open-watch-cinema.sqlite`；新增的幂等回执也在这同一个数据库。浏览器新增笔记必须提供 UUID `Idempotency-Key`，同一编号复用不同正文返回 409。若上次写入后进程在记录回执之前中断，保留待核对状态并拒绝自动重放，防止重复新增。
- 修改笔记使用原生 `expectedVersion`：不同字段按上游规则合并，同一字段冲突返回 409，保留草稿并显示最新内容。采用新版本基准须由用户明确点击。
- `POST /api/rooms/{id}/playback` 要求 `expectedPlayback`，内容为最近读回房间的 `lastPositionMs`、`playbackState`、`seekVersion`。缺少返回 428，不匹配返回 409。桥接服务在同一进程锁内比较和写入。容器内 Node 不对外公开；直接绕过桥接写入不在这一并发控制范围。
- 固定上游 SSE 只有失效通知，没有可回放事件 ID。连接和重连时读取房间快照，再用 `GET /api/rooms/{id}/messages?sinceMessageId=N` 补读持久消息。该游标在桥接侧基于原生记录过滤；不会宣称上游有事件日志重放。笔记在重连后重新读取原生修订快照。
- 活跃 SSE 每秒复核影院令牌，撤销或到期会发 `auth-expired` 并关闭。浏览器随即清除会话凭据和播放器。客户端按消息 ID 合并，写消息复用 nonce。
- 共享模式不会写同帧旧 R2 数据。本机共看、旧 MCP 工具和前台监听仍属于旧模式，尚未改为访问 Émoi。浏览器会话凭据不会自动交给 Worker。
- 缓存版本为 v28，以便已经安装过 v27 的 PWA 更新；56 个预缓存文件存在。真实 iOS 安装和升级仍需设备验收。

本地实际验证：令牌与来源测试 16 项通过；浏览器客户端测试 5 项通过；上游 Node 测试 313 通过、1 项桌面探测测试因 Linux 环境跳过；observer 32 项、visuals 33 项、同帧 11 项通过。`tests/cinema_shared_runtime.py` 使用固定上游运行时、真实 HTTP、合成 MP4/SRT 和临时 SQLite，覆盖双向数据、重复提交、冲突、Range、CORS、字幕、SSE、进程重启和撤销。

浏览器中验证了两个真实前端的同房间读取、同帧消息在 Émoi 出现、Émoi 笔记在同帧出现、刷新恢复、原生视频及字幕、已建立 SSE 的撤销退出。开发预览通过仅开发环境的反代连接同一服务；这不替代生产两域名间的 HTTPS 验收。没有执行真实浏览器断网故障注入或 iPhone/PWA 验收。

Docker CLI/守护进程在本工作环境不可用；已把真实运行时测试、镜像构建、健康检查、命名卷和容器重启验证纳入预检工作流，但本轮 HEAD 未查到 GitHub Actions 运行回执，因此 Docker 构建、容器重启不能标记通过。生产 `/readyz` 和 `/relay/healthz` 均返回 ok；仅只读探测，没有替换容器或修改生产数据。
