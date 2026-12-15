# 每轮回复时间记录

新增 reply_timings 表，一条记录对应一次用户发送（turn_id），通过 session_id 与 user_sessions 关联，取得支持/反对及快速/慢速条件。第4轮之后领取验证码的输入不计作新的AI轮次。

## 字段定义

- sent_at：浏览器点击发送的 UTC 时间。
- first_visible_ms：从发送到首个文字被 React 提交到页面的毫秒数（包括固定立场句，不包括等待动画）。
- generation_finished_ms：从发送到浏览器收到后台 done 事件的毫秒数，表示完整回复已接收，不是服务端模型的精确完成时刻。
- display_finished_ms：从发送到最后一个字符提交到页面的毫秒数。
- wait_ms：等于 first_visible_ms，即用户首次等到文字的时长。
- display_ms：display_finished_ms − first_visible_ms，包含逐字显示及后续流式内容等待。
- total_ms：等于 display_finished_ms。
- planned_delay_ms：本轮开头设定等待，快速0，慢速6500。
- char_interval_ms：设定字符间隔，快速组15、慢速组55。
- 慢速组每轮第一个中文句号后额外停顿3000毫秒、第二个后额外停顿1500毫秒，计入 display_ms 和 total_ms，不计入 char_interval_ms。
- events_json：等待开始、首字、收到完整回复、显示完成、中途停顿开始/结束、页面隐藏/恢复、中断及错误的相对时间。
- round_number：第1–4轮；turn_id：每次发送唯一编号；sequence：快照序号，防止乱序请求覆盖最新记录。
- status：waiting / displaying / completed / interrupted / error。
- recorded_at：记录首次写入服务端的时间。

时长使用浏览器 performance.now()，不通过客户端与服务端时钟相减。首字和末字记录 React DOM 提交的时间，接近显示时间，但不是屏幕硬件实际呈现像素的测量。浏览器后台标签页可能被限速，因此记录 hidden / visible 事件供分析时筛选。刷新或退出时尽力上报 interrupted，不把未显示完的轮次标为完成。

浏览器在关键节点异步上传快照，不阻塞聊天；未成功提交的数据保留在当前浏览器 localStorage，下次进入聊天页重试。强制关闭、清理浏览器存储或持续断网仍可能造成缺失，分析时不要用设定等待值填补实测空值。

## 建表

本地后端正常启动时 Base.metadata.create_all 会创建新表，不删除旧表或旧数据。

后端默认在启动时检查并创建所需表、执行迁移。部署前请确认 DATABASE_URL 指向正确的实验数据库，并确保数据库账号有建表和迁移权限。如需由管理员单独管理表结构，可设置 RUN_DB_MIGRATIONS=false。没有新表时上报无法落库，浏览器会保留待上传快照。
