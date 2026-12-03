# Émoi V34 · 群聊指定回复对象

本次从 AionsHome 的「指定谁回复」能力中融合群聊单条消息的回复对象选择，并沿用 Émoi v2 联系人身份、独立模型路由和顺序回复机制。

## 行为

- 默认不发送 reply_to_contacts：当前群聊里所有已绑定可用模型的成员按既有顺序依次回复，保持旧行为。
- 发送 reply_to_contacts：只让列出的群成员回复；数组顺序就是本轮 AI 回复顺序。
- 仅允许当前群聊成员；重复 ID、空数组、非群聊指定、群外联系人和非群聊指定都会被拒绝。
- 被选中的联系人必须已经绑定可用模型；未绑定时返回 HTTP 409，不会静默跳过。
- 前端在群聊设置中选择「全员回复」或「指定成员」，并在输入框提示当前选择。
- 前端将每个群聊的默认选择保存在当前浏览器本地；每条消息仍会把当次选择显式发送到服务端。这个偏好暂不跨设备同步。

## API

POST /emoi/v2/conversations/{conversation_id}/messages

```json
{
  "text": "这条只让乙回答",
  "nonce": "a-unique-client-message-id",
  "reply_to_contacts": ["<current-group-contact-uuid>"]
}
```

不传 reply_to_contacts 即为全员回复。

## 验收

tests/test_emoi_contacts_v2.py 覆盖单人回复、多人自定义顺序、群外 ID、未绑定模型、重复 ID、空数组和私聊误用。原有全员顺序回复及幂等测试继续保留。

本次不实现「让两位 AI 自主互聊」；那需要独立的群聊回合上限、停止条件和预算控制，不能把单条消息的指定回复冒充为自主互聊。
