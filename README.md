# Vampire Survivors MVP (吸血鬼幸存者风格 - 最小可行版)

一个使用原生 HTML5 Canvas + 原生 JS 实现的轻量 roguelike 幸存者玩法原型。零依赖、可离线运行、移动端可玩。

## 已完成功能
- 角色移动：WASD/方向键，或触摸按住屏幕朝指针方向移动
- 自动攻击：自动寻找最近目标发射投射物，含穿透、子弹寿命；新增多技能系统（环绕刀刃、雷击、能量领域、散射、冲击波）
- 敌人系统：持续在视野外生成，自动追踪玩家；难度随时间提升
- 碰撞系统：子弹命中、敌我接触伤害、经验宝珠吸附与拾取
- 成长系统：经验/升级，升级时从 3 个随机升级中选择（攻速、伤害、速度、弹速、贯穿、上限生命、磁吸）
- HUD：生命、经验、等级、计时、击杀数，暂停/继续
- 结算面板：显示存活时间、击杀数、等级，支持 Web Share 或复制战绩
- 响应式与无障碍：语义化结构、ARIA、移动端适配

## 使用方法
- 运行 index.html 即可开始游戏
- 操作：
  - 键鼠：WASD/方向键移动，P 暂停/继续
  - 触摸：按住屏幕并拖动朝指针方向移动

## 项目结构与入口
- 入口页面：/index.html
- 资源：
  - 样式：/css/style.css
  - 脚本：/js/main.js

## 功能入口与参数
- 页面路径：/
- 运行时热键：P 切换暂停；其余交互在页面内
- 升级池：含基础属性增强与技能获取/强化卡；未拥有的技能卡更易出现

## 尚未实现（MVP 之外）
- 多种敌人种类与精英/首领波次
- 武器多样化与同时多武器系统
- 宝箱、被动道具系统
- 地图无限滚动与关卡/事件
- 存档系统、成就与排行榜
- 声音/音乐与特效粒子
- 设置菜单（画质、震动、音量等）

## 推荐下一步
1. 技能深化：为每个技能提供 3-4 级进阶（形态变化、特效增强）
2. 敌人多样化与精英波次、掉落机制
3. 加入音效与命中反馈（屏幕抖动、受击闪烁）
4. 地图无限平铺与道具箱
5. 性能优化（对象池、空间分区）
6. 移动端 UI 改善（虚拟摇杆）

## 数据模型与存储
- 本原型未使用持久化数据表（仅内存状态）。若需接入表 API 可扩展如下：
  - 表名 scores：id、name(text)、time(number, 秒)、kills(number)、level(number)、created_at(datetime)

## 部署
To deploy your website and make it live, please go to the Publish tab where you can publish your project with one click. The Publish tab will handle all deployment processes automatically and provide you with the live website URL.

## 项目目标
- 目标：在最短时间内验证幸存者类核心循环（移动-刷怪-升级-变强）是否有乐趣与平衡感
- 特性：零依赖、简单易懂、可拓展
