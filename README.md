# 布丁宠物 · 上门喂猫遛狗

[打开网站](https://pudding-pet.pudding-pet.workers.dev/) · [登录或注册](https://pudding-pet.pudding-pet.workers.dev/#login) · [GitHub Pages 访客入口](https://deliceclq.github.io/pudding-pet/)

单页服务体验，参考 [2023 年公开的微信布丁预约教程](https://jingyan.baidu.com/article/d8072ac4d6c2ebad95cefde7.html) 中的喂养师推荐列表、青色按钮、粉色评分和服务标签。本站与布丁宠物无官方关联。

## 体验首页

选择上海、杭州或北京，按喂猫、遛狗和日期筛选，按距离、评分或价格排序。点击「进入主页」可以预览喂养师资料、服务项目和费用清单。点击爱心会将收藏保存在当前浏览器中。

首页会展示审核通过的喂养师和少量示例资料。平台不调用定位或支付服务，需求和接单先以站内状态流转为主。

## 照护需求和接单

登录后打开 [照护需求](https://pudding-pet.pudding-pet.workers.dev/#requests)，选择自家宠物，填写喂猫或遛狗、服务日期、时段、区域、预算和照护说明。详细门牌地址不要写入需求，确认喂养师后再通过合适的沟通方式约定。

审核通过的喂养师会在匹配城市的公开需求中看到需求，可以填写留言申请接单。宠物主人选择一位后，需求进入「待服务」，喂养师可开始服务，主人在完成后标记完成。订单完成后，主人和喂养师各可提交一次评价，喂养师也可以在服务中添加文字或照片记录。个人中心会按已完成订单预算显示预计服务收入和本月统计。当前不开放在线支付、实名认证、提现或平台结算。

每个账号最多保留 20 个进行中的需求。订单状态由数据库条件更新保护，重复申请、取消后的旧需求和过期状态不能重复操作。

## 订单详情、站内沟通和服务提醒

从照护需求或[服务提醒](https://pudding-pet.pudding-pet.workers.dev/#notifications)打开订单，查看服务时段、预算、区域、照护说明和双方称呼。只有主人和最终确认的喂养师可以进入订单详情。确认后可发 500 字以内的消息和照护照片，喂养师还可添加服务记录。完成或取消后双方仍能查看历史记录，完成后双方各可评价一次。选取 10 MB 以内的 JPG、PNG 或 WebP，浏览器会先等比缩小并转为 JPEG。不要发送联系方式、门锁密码或门牌号。文字过滤只识别部分常见格式，不会检查图片内容。

登录后点击页头铃铛查看申请、确认、服务进度、取消和消息提醒。对同一订单的新消息合并提示，可逐条或全部标为已读。双方从北京时间服务前一天零点收到待服务提醒，临近服务才确认时会立即显示。开始和取消会移除待服务提醒。只提供站内提醒，未接入微信、短信或系统推送。前台订单页约每 12 秒刷新一次，切回页面时也会刷新。

## 账号和登录

手机可直接打开[正式站登录页](https://pudding-pet.pudding-pet.workers.dev/#login)。GitHub Pages 的登录链接进入同一正式站。需允许本站使用 Cookie。应用内浏览器与系统浏览器可能各自保存登录状态。

注册会在 Cloudflare D1 中创建真实账号。用户可以在不同设备上登录，当前设备的会话有效期为 7 天。点击顶部「个人中心」可查看有效期并退出。访客与各账号的收藏分别保存在当前站点的当前浏览器中，暂不跨设备同步。暂不支持自助找回密码。

账号为 3–24 个汉字、英文字母、数字或下划线，英文不区分大小写。密码为 10–128 个字符。后端使用独立随机盐、PBKDF2-SHA256 和服务端 HMAC 密钥验证密码。浏览器只通过 Secure、HttpOnly、SameSite=Lax Cookie 持有会话令牌，数据库仅保留令牌摘要。注册和登录按客户端 IP 与账号限频。

## 个人中心、宠物和喂养师申请

同一个账号可以管理自家宠物，也可以申请为附近家庭提供服务。下列内容保存在 Cloudflare D1 中，换设备登录后可查看。请勿填写门锁密码、详细住址、证件号码或联系方式。

- [个人中心](https://pudding-pet.pudding-pet.workers.dev/#me) 可选头像、修改昵称、城市和简介。昵称不会改变登录账号。
- [我的宠物](https://pudding-pet.pudding-pet.workers.dev/#pets) 每个账号最多保存 20 份档案，可添加、编辑或删除。照片支持 10 MB 以内的 JPG、PNG、WebP，浏览器先居中裁剪，再上传压缩后的方形 JPEG。宠物档案不会出现在首页。
- [申请成为喂养师](https://pudding-pet.pudding-pet.workers.dev/#sitter) 可选择上门喂猫、遛狗或两者，填写每次约 30 分钟的期望报价、服务区域、日期类型、时段和照护经验。待审核时可修改或撤回。撤回会清除申请内容，保留状态。未通过时可根据反馈重新申请。

## 人工审核

进入 [管理后台](https://pudding-pet.pudding-pet.workers.dev/admin)，或使用已授权的账号从个人中心进入。首次获得权限后需要重新输入原账号密码。网站和管理后台共用登录会话，在后台退出也会退出当前浏览器的主站账号。

1. 打开「喂养师审核」，默认按提交时间从早到晚显示待审核的申请。可搜索账号、称呼、城市或区域，也可以按状态筛选。
2. 点「去审核」，查看申请人的服务范围、报价、时段和照护经验。选择「通过申请」或「驳回申请」后再次确认。驳回必须填写原因，意见最多 300 字，申请人可以看到。
3. 申请人在「喂养师申请」页刷新即可看到结果。管理员可在「审核记录」查询审核人、时间和反馈。申请人重新提交后会生成新编号，旧记录保留审核结论。
4. 「用户列表」可搜索登录账号和昵称，查看注册时间、账号类型、宠物数量和申请状态。私人宠物照片、照护提醒等内容不会返回给管理员。

管理员不能审核自己的申请。只处理当前仍待审核的申请，重复提交、撤回后的申请以及修改前的旧版本都无法通过。审核不包含实名认证。通过后，称呼、服务范围、报价、时段和照护经验可在正式站首页展示，并可申请接单。

## 订单纠纷与评价举报

订单参与者可以在订单详情的评价区域提交举报，选择服务纠纷、隐私问题、安全问题、评价举报或其他原因，并填写具体说明。管理员后台的「订单纠纷」可以按待处理、已处理和已驳回筛选，查看订单、宠物、举报人和说明，保存处理备注。管理员也可以隐藏违规评价，隐藏后不会继续显示给订单双方，处理原因会保留在后台记录中。

举报处理和评价隐藏都需要管理员会话，用户不能越权查看其他订单或修改处理结果。平台目前没有接入自动仲裁、退款或赔付。

## 取消、改期和爽约

主人可以在待接单或待服务阶段选择取消原因。已确认的喂养师不能直接修改主人的订单安排，可以申请退出服务，系统会记录退出原因。订单进入待服务或服务中后，任一参与者可以提出新的日期和时段，另一方确认后才会更新订单，原安排在确认前仍然有效。订单参与者也可以提交爽约说明，所有取消、改期和爽约事件都会出现在订单详情和管理员后台的「订单异常」中。

权限由数据库所有者在 D1 的 `admin_accounts` 表中按已有账号 ID 授予或撤销。网页没有开放修改权限的功能。站点没有默认管理员或内置密码，切勿把账号、密码或审核资料提交到仓库。

## 本地预览与发布

GitHub Pages 从 `main` 根目录发布静态首页，登录入口跳转到托管前端和接口的同一 Workers 域名。直接打开本地 HTML 也会转到线上登录。请勿在静态服务器上输入测试密码。

使用 Node 22.19 或更高版本。运行 `node --test server/auth.test.mjs` 可在内存数据库中测试登录、账号隔离、宠物档案和申请审核流程。完整本地预览用 Wrangler 4，先在未跟踪的 `.dev.vars` 中设置单独的随机 `AUTH_PEPPER`，再运行以下命令。

```sh
npx wrangler d1 migrations apply pudding-pet-auth --local
npx wrangler dev
```

线上 D1 和 Worker 已配置。后续如有新的数据库迁移，先运行 `npx wrangler d1 migrations apply pudding-pet-auth --remote`。修改后用 `npx wrangler deploy` 更新 Workers。保留 Cloudflare 中现有的 `AUTH_PEPPER` 密钥，直接替换会导致原有密码无法验证。不要把密钥写入代码或静态文件。GitHub 推送只会更新 Pages。

- `index.html` 包含首页布局与小图标。
- `home.css` 定义电脑、平板与手机布局。
- `home.js` 包含演示数据、筛选、收藏与弹窗交互。
- `auth.js` 处理账号界面、注册登录、状态恢复和退出。
- `admin.html`、`admin.css`、`admin.js` 与 `server/admin.mjs` 提供管理后台、统计、审核和历史查询。
- `members.js`、`members.css` 和 `server/members.mjs` 提供个人中心页面与资料接口。
- `server/orders.mjs` 处理照护订单、图文消息、服务记录、双方评价、收益统计和提醒。`0005_messaging.sql`、`0006_records_reviews.sql` 通过数据库触发器同步生成通知。使用 Node.js 22.13 或更新版本执行 `node server/auth.test.mjs` 验证账号、权限和订单流程。
- `server/worker.mjs` 提供同源账号接口，`server/migrations` 保存数据库迁移。
- `images/logo.svg` 与 `images/friends.svg` 为本站绘制的图形。

## 首页示例照片

宠物照片取自 [Unsplash](https://unsplash.com/license)，已经裁剪并保存在本站。下列链接对应各文件的图片来源。

- [ginger.jpg](https://images.unsplash.com/photo-1573865526739-10659fec78a5)
- [sunny.jpg](https://images.unsplash.com/photo-1552053831-71594a27632d)
- [tabby.jpg](https://images.unsplash.com/photo-1574158622682-e40e69881006)
- [corgi.jpg](https://images.unsplash.com/photo-1612536057832-2ff7ead58194)
- [walk.jpg](https://images.unsplash.com/photo-1548199973-03cce0bbc87b)
- [white.jpg](https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba)
- [shiba.jpg](https://images.unsplash.com/photo-1583511655857-d19b40a7a54e)
- [kitten.jpg](https://images.unsplash.com/photo-1574144611937-0df059b5ef3e)
- [retriever.jpg](https://images.unsplash.com/photo-1558788353-f76d92427f16)
- [lounge.jpg](https://images.unsplash.com/photo-1513245543132-31f507417b26)
- [sleep.jpg](https://images.unsplash.com/photo-1541781774459-bb2af2f05b55)
- [dog.jpg](https://images.unsplash.com/photo-1530281700549-e82e7bf110d6)
