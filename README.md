# 墨契 · 本地电子签演示

[ESIGN-001](https://github.com/fgmvrvptjv-svg/2026.12.30/issues/1) 的中文双会话原型。甲方填写信息、编辑条款并生成专用链接，乙方阅读固定版本、按要求完成模拟核验并手写签名。双方查看同一份签署结果。

**只在本机使用虚构信息和演示笔迹。** 不发送短信或邮件，不访问摄像头，不采集人脸，不接入实名或付费服务。没有正式认证或法律效力保证。不要把链接、数据库、带签名的截图或测试日志发到公开位置。

## Windows 快速启动

在要评审的提交上，用 PowerShell 进入仓库根目录。使用自带 npm 和 SQLite 的 Node.js 24.15+，本次实测 26.15.1。启动应用和运行接口测试都无需安装依赖。

```powershell
node -v
node server.js
```

打开 http://127.0.0.1:3000/ ，保持终端运行。`Ctrl+C` 停止。端口冲突时在启动前运行 `$env:PORT='3100'` 并使用终端显示的地址。始终用相同主机名。服务只监听回环地址，手机视口请用本机浏览器设备模拟。

1. 在普通窗口点「填入示例」，选择是否要求核验。生成草稿，编辑条款，预览并确认发起。
2. 复制乙方专用链接，在本机 InPrivate 窗口中粘贴完整链接。填入「虚构乙方」和 `10000000001`，核对全文。若开启核验，先选择本地模拟场景并执行。
3. 手写一条折线，确认签名后再确认签署。甲方停留在详情页等待自动更新，或在「合同记录」打开该版本。两端刷新核对结果。
4. 甲方点「修改并重新发起」可生成下一版本。旧链接在原有效期内仍有效。未发出的草稿、未提交的乙方表单和笔迹只在页面内保存，刷新前请注意。

## 配置和重置

环境变量只需在启动前为当前终端设置，重启服务生效。

|变量|默认值|说明|
|---|---|---|
|`PORT`|`3000`|本机 HTTP 端口|
|`FACE_MODE`|`mock`|本地模拟。设为 `off` 验证服务未配置，其余非 mock 值也关闭服务|
|`LINK_TTL_SECONDS`|`604800`|新链接有效秒数，1 至 31536000。可临时设为 30 测过期|

```powershell
$env:FACE_MODE='off'
node server.js
# 停止后恢复默认
Remove-Item Env:FACE_MODE, Env:LINK_TTL_SECONDS, Env:PORT -ErrorAction SilentlyContinue
```

重置会清空全部本地演示合同、笔迹及核验记录，并使原链接失效。先关闭页面，停止服务，确认当前目录为本仓库根目录且不需要保留数据，再运行以下命令。重启会自动建表。

```powershell
Remove-Item -LiteralPath .\data\esign.sqlite
node server.js
```

## 测试

```powershell
npm.cmd test
# 浏览器测试额外需要本机 Edge 及锁定的开发依赖
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run test:e2e
```

若没有 Edge，可安装 Playwright 对应的 Chromium（需联网），在运行浏览器测试前执行 `npx.cmd playwright install chromium` 和 `$env:E2E_CHANNEL='chromium'`。测试在独立端口运行，不依赖已启动的演示服务。

- [方案、接口与正式接入条件](docs/design.md)
- [复现步骤、实测记录与限制](docs/verification.md)
