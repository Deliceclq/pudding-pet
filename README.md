# 布丁宠物 · 上门喂猫遛狗

[查看网页演示](https://deliceclq.github.io/pudding-pet/)

单页设计练习，参考 [2023 年公开的微信布丁预约教程](https://jingyan.baidu.com/article/d8072ac4d6c2ebad95cefde7.html) 中的喂养师推荐列表、青色按钮、粉色评分和服务标签。本站与布丁宠物无官方关联。

## 体验首页

选择上海、杭州或北京，按喂猫、遛狗和日期筛选，按距离、评分或价格排序。点击「进入主页」可以预览喂养师资料、服务项目和费用清单。点击爱心会将收藏保存在当前浏览器中。

资料、距离、评价、价格和休息日都是演示数据。页面不调用定位或支付服务，不收集地址或联系方式，也不会发出订单。

## 本地预览与发布

直接打开 `index.html`，也可以在项目目录运行 `python -m http.server 8080 --bind 127.0.0.1`。页面无需构建，GitHub Pages 从 `main` 分支根目录发布。

- `index.html` 包含首页布局与小图标。
- `home.css` 定义电脑、平板与手机布局。
- `home.js` 包含演示数据、筛选、收藏与弹窗交互。
- `images/logo.svg` 与 `images/friends.svg` 为本站绘制的图形。

## 宠物照片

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
