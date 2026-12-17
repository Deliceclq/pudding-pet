# 布丁宠物 · 上门喂猫遛狗

[打开网站](https://pudding-pet.pudding-pet.workers.dev/) · [登录或注册](https://pudding-pet.pudding-pet.workers.dev/#login) · [GitHub Pages 访客入口](https://deliceclq.github.io/pudding-pet/)

单页设计练习，参考 [2023 年公开的微信布丁预约教程](https://jingyan.baidu.com/article/d8072ac4d6c2ebad95cefde7.html) 中的喂养师推荐列表、青色按钮、粉色评分和服务标签。本站与布丁宠物无官方关联。

## 体验首页

选择上海、杭州或北京，按喂猫、遛狗和日期筛选，按距离、评分或价格排序。点击「进入主页」可以预览喂养师资料、服务项目和费用清单。点击爱心会将收藏保存在当前浏览器中。

首页推荐的喂养师、距离、评价、价格和休息日均为演示数据。页面不调用定位或支付服务，也不会发出订单。

## 账号和登录

注册会在 Cloudflare D1 中创建真实账号。用户可以在不同设备上登录，当前设备的会话有效期为 7 天。点击顶部「个人中心」可查看有效期并退出。访客与各账号的收藏分别保存在当前站点的当前浏览器中，暂不跨设备同步。暂不支持自助找回密码。

账号为 3–24 个汉字、英文字母、数字或下划线，英文不区分大小写。密码为 10–128 个字符。后端使用独立随机盐、PBKDF2-SHA256 和服务端 HMAC 密钥验证密码。浏览器只通过 Secure、HttpOnly、SameSite=Lax Cookie 持有会话令牌，数据库仅保留令牌摘要。注册和登录按客户端 IP 与账号限频。

## 个人中心、宠物和喂养师申请

同一个账号可以管理自家宠物，也可以申请为附近家庭提供服务。下列内容保存在 Cloudflare D1 中，换设备登录后可查看。请勿填写门锁密码、详细住址、证件号码或联系方式。

- [个人中心](https://pudding-pet.pudding-pet.workers.dev/#me) 可选头像、修改昵称、城市和简介。昵称不会改变登录账号。
- [我的宠物](https://pudding-pet.pudding-pet.workers.dev/#pets) 每个账号最多保存 20 份档案，可添加、编辑或删除。照片支持 10 MB 以内的 JPG、PNG、WebP，浏览器先居中裁剪，再上传压缩后的方形 JPEG。宠物档案不会出现在首页。
- [申请成为喂养师](https://pudding-pet.pudding-pet.workers.dev/#sitter) 可选择上门喂猫、遛狗或两者，填写每次约 30 分钟的期望报价、服务区域、日期类型、时段和照护经验。待审核时可修改或撤回。撤回会清除申请内容，保留状态。未通过时可根据反馈重新申请。

## 人工审核

当前由站点管理员在 Cloudflare 的 D1 数据库 `pudding-pet-auth` 控制台处理。没有公开的审核接口或管理页面。审核仅针对申请资料，未接入实名认证。通过后不会自动公开个人信息，暂不开放实际接单或结算。

先查看待审核记录，确认所审资料和对应的申请编号。请勿将查询结果放入公开仓库。

```sql
SELECT id, details, datetime(submitted_at, 'unixepoch', '+8 hours') AS submitted_beijing
FROM sitter_applications
WHERE status = 'pending'
ORDER BY submitted_at;
```

核对后用实际申请编号替换下方占位符，只执行对应的一条语句。反馈会展示给申请人。修改申请会生成新编号，撤回后也不能继续审核。如果没有返回编号，请重新查询核对。

```sql
-- 通过
UPDATE sitter_applications
SET status = 'approved', feedback = '', reviewed_at = unixepoch()
WHERE id = '本次审核的申请编号' AND status = 'pending' RETURNING id;

-- 未通过，按实际情况填写反馈
UPDATE sitter_applications
SET status = 'rejected', feedback = '请补充照护经验后重新申请。', reviewed_at = unixepoch()
WHERE id = '本次审核的申请编号' AND status = 'pending' RETURNING id;
```

申请人在「喂养师申请」页点击「刷新进度」即可看到审核结果。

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
- `members.js`、`members.css` 和 `server/members.mjs` 提供个人中心页面与资料接口。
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
