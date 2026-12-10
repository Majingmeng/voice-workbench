# -*- coding: utf-8 -*-
"""英文版预览：只替换界面文案（A 区），不动布局 / 字体 / 结构。
映射表按 key 长度降序自动替换，长句优先，避免短词把整句切碎。
同时导出《中英术语表》草稿与「剩余中文」报告。
"""
import os
import re

ROOT = r"D:\workbuddy存储\2026-12-09-19-10-21\英文版预览"
OUT = r"D:\workbuddy存储\2026-12-09-19-10-21"
TARGETS = [
    "src/App.tsx",
    "src/api.ts",
    "src/runtime.tsx",
    "src/index.css",
    "src/CreateVoicePage.tsx",
    "src/Onboarding.tsx",
    "src/SpeakerRecognitionModal.tsx",
    "src/scriptModel.ts",
    "src/speakerRecognition.ts",
    "src/onbShots.ts",
]

# 每行格式： 中文 ||| English
PAIRS = r"""
登录后继续使用配音工作台 ||| Sign in to continue to Voice Studio
设置已保存并应用到当前工作台。 ||| Settings saved and applied to this workbench.
设置已保存并应用到当前工作台 ||| Settings saved and applied to this workbench
本地版无需登录，直接关窗口即可退出 ||| Local mode needs no sign-in. Just close the window to exit.
本地后端未就绪，请关掉窗口重新打开工作台 ||| Local backend not ready. Close and reopen the workbench.
预览模式：请双击「启动工作台.bat」打开完整工作台 ||| Preview mode: double-click 'Launch Workbench.bat' to open the full workbench.
当前是界面预览模式，未连接后端。请用「启动工作台.bat」打开。 ||| UI preview mode, no backend connected. Open 'Launch Workbench.bat'.
后端接口 ${method} 不可用，关掉窗口重新打开工作台即可 ||| Backend method ${method} is unavailable. Close and reopen the workbench.
服务端暂不提供删除账号，可用「停用」代替 ||| The server does not support deleting accounts. Use Disable instead.
把账号与初始密码发给兼职即可。停用后立即无法生成；修改密码后需要重新登录。 ||| Send the account and initial password to the contributor. Disabling stops generation immediately; a password change requires a new sign-in.
额度按自然月计算，每月 1 号自动归零。 ||| Quota resets on the 1st of each calendar month.
API Key 在连接设置中修改，仅管理员可见。 ||| Change API keys in Connection Settings; admin-only.
点数 = 实际提交给 11labs 的字符数 × 倍率 ||| Credits = characters submitted to 11labs x rate
普通账号不可查看密钥；请勿分享服务凭据。 ||| Standard accounts cannot view keys. Do not share credentials.
密钥仅管理员可见；使用 OpenAI 兼容接口。 ||| Keys are admin-only; uses an OpenAI-compatible API.
两次输入的新密码不一致，请重新输入。 ||| The new passwords do not match. Please try again.
忘记密码请联系管理员 · ||| Forgot your password? Contact an admin ·
生成或保存设置后，状态会显示在这里。 ||| Status appears here after generating or saving settings.
选择一条作品以查看音频详情 ||| Select a work to see audio details
标签会以 [标签名] 形式插入，保留原有正文。 ||| Tags are inserted as [tag name]; the original text is preserved.
点选标签插入光标处，可在正文中间添加 ||| Click a tag to insert it at the cursor, even mid-text
角色名称与音色设置会应用到脚本编辑器 ||| Character names and voice settings apply to the script editor
改名后把脚本编辑器里同名角色胶囊一起改名 ||| Rename matching character chips in the script editor too
用稳定 id 匹配；key 不再随 name 变化，输入框不会打一个字就失焦 ||| Match by stable id; keys no longer change with name, so inputs keep focus
按稳定 id 删除；删除后编辑器同步 effect 会移除对应角色胶囊 ||| Delete by stable id; the editor sync effect removes the matching chip
「已使用」由脚本里是否出现「名字:」实时派生 ||| "Used" is derived from whether "name:" appears in the script
角色表里每个角色的音色，按显示名反查回 voice_id，供 generate / enhance 使用 ||| Resolve each character's voice back to voice_id for generate / enhance
重建编辑器：后端只认行首「名字:」标签，而 LLM 可能把前缀挤到行中； ||| Rebuild the editor: the backend only accepts a "name:" prefix at line start, while an LLM may move it mid-line;
按已知角色前缀全文切段，每个说话者一行，前缀还原成角色胶囊、[tone] 还原成语气胶囊。 ||| Split the text by known character prefixes, one line per speaker, restore prefixes as character chips and [tone] as tone chips.
表单初始值取的是挂载时的 cfg，而 cfg 是异步加载的；cfg 到达后把真实配置同步进表单， ||| Form defaults come from cfg at mount, but cfg loads async; sync the real config into the form once it arrives,
否则会显示 openai 等默认值，保存时还会把真实配置覆盖掉。 ||| otherwise defaults like openai show up and saving would overwrite the real config.
连接测试与保存状态会显示在此；当前尚未测试。 ||| Connection test and save status appear here. Not tested yet.
Eleven v4 · 安全连接 · 记录按账号隔离 · 额度按月重置 ||| Eleven v4 · Secure connection · Per-account history · Monthly quota reset
ElevenLabs 官方提示词 · 需配置模型 ||| ElevenLabs official prompt · Requires a model
免配置 · 按本地规则添加，偏模板化 ||| No setup · Rule-based, template-like
全局设置 · 不影响角色音色配置 ||| Global settings · Does not change per-character voice settings
深色主题后续提供，当前固定默认浅色 ||| Dark theme coming soon; light theme is currently fixed
正在从 11labs 加载音色库… ||| Loading voice library from 11labs…
从 11labs 加载音色库 ||| Load voice library from 11labs
已用${mode === "ai" ? "AI" : "本地"}方式写入语气标签，点「撤销上次增强」可还原 ||| Tone tags written in ${mode === "ai" ? "AI" : "Local"} mode. Use "Undo last enhancement" to revert.
已用${aiTagMode === "ai" ? "AI" : "本地"}方式处理文本 ||| Processed text in ${aiTagMode === "ai" ? "AI" : "Local"} mode
${type === "eleven" ? "ElevenLabs" : "LLM"} 连接正常，可以保存设置。 ||| ${type === "eleven" ? "ElevenLabs" : "LLM"} connected. You can save the settings.
给 @${account.name} 设置新密码（至少 6 位） ||| Set a new password for @${account.name} (min. 6 characters)
密码已改，@${account.name} 需要重新登录 ||| Password changed. @${account.name} needs to sign in again
账号 @${r.username} 已创建，把账号密码发给兼职就行 ||| Account @${r.username} created. Send the credentials to the contributor.
已${account.enabled ? "停用" : "启用"} @${account.name} ||| ${account.enabled ? "Disabled" : "Enabled"} @${account.name}
${account.name} 每月点数 ||| ${account.name} monthly credits
${account.name} 有效月份 ||| ${account.name} valid month
暂停 ${record.filename} ||| Pause ${record.filename}
播放 ${record.filename} ||| Play ${record.filename}
删除${role.name} ||| Delete ${role.name}
${favoriteVoices.has(voice.name) ? "取消收藏" : "收藏"}${voice.name} ||| ${favoriteVoices.has(voice.name) ? "Unfavorite" : "Favorite"} ${voice.name}
为 {voiceMenu.roleName} 设置默认音色 ||| Assign a default voice for {voiceMenu.roleName}
共 {managerRoles.length} 个角色 ||| {managerRoles.length} characters total
共 {visibleRecords.length} 条示例记录 ||| {visibleRecords.length} sample records
展开全部 ${allRoleNames.length} 个⌄ ||| Expand all ${allRoleNames.length}⌄
已选中 {selectedText.length} 字 ||| Selected {selectedText.length} characters
{characterCount} 字符 ||| {characterCount} characters
{charCount} 字符 · {speakerCount} 个说话者 ||| {charCount} characters · {speakerCount} speakers
{record.characters} 字符 · {record.createdAt} ||| {record.characters} characters · {record.createdAt}
${used.toLocaleString("zh-CN")} · 不限额 ||| ${used.toLocaleString("en-US")} · Unlimited
${used.toLocaleString("zh-CN")} / ${limit.toLocaleString("zh-CN")} 字符 ||| ${used.toLocaleString("en-US")} / ${limit.toLocaleString("en-US")} characters
${Number(rt.quota?.remaining ?? 0).toLocaleString("zh-CN")} ||| ${Number(rt.quota?.remaining ?? 0).toLocaleString("en-US")}
合计　{usage.reduce((n, x) => n + (x.count || 0), 0)} 次　·　 ||| Total {usage.reduce((n, x) => n + (x.count || 0), 0)} runs ·
{usage.reduce((n, x) => n + (x.points || 0), 0).toLocaleString("zh-CN")} 点　·　 ||| {usage.reduce((n, x) => n + (x.points || 0), 0).toLocaleString("en-US")} pts ·
{usage.reduce((n, x) => n + (x.total_chars || 0), 0).toLocaleString("zh-CN")} 字符 ||| {usage.reduce((n, x) => n + (x.total_chars || 0), 0).toLocaleString("en-US")} characters
点 · 当前账号 {rt.user?.username || "本地"} ||| pts · Current account {rt.user?.username || "Local"}
当前账号 {rt.user?.username || "本地"} · 管理员与兼职均可使用 ||| Current account {rt.user?.username || "Local"} · Available to admins and contributors
提交字符 4,864　·　耗时 46.2 秒　·　最后生成 2026-11-20 13:42 ||| 4,864 chars submitted · 46.2 s · Last generated 2026-11-20 13:42
生成完成 · ${(r.files || []).length} 个文件 · 耗时 ${r.elapsed}s ||| Generation complete · ${(r.files || []).length} files · Elapsed ${r.elapsed}s
toLocaleString("zh-CN") ||| toLocaleString("en-US")
走廊里空无一人，她终于把那口气吐了出来。 ||| The hallway was empty; she finally let out the breath she had been holding.
破碎的月光落在领口的银饰上。 ||| broken moonlight catching the silver at his collar.
我以为他们先找到你了。 ||| I thought they had found you first.
欢迎收听本期节目，今天我们聊聊声音与想象力。 ||| Welcome to this episode. Today we are talking about voice and imagination.
城市醒来的时候，第一束光落在旧车站的钟楼上。 ||| As the city woke, the first light fell on the clock tower of the old station.
他从阴影里走出来， ||| He stepped out of the shadows,
你来了。 ||| You came.
旁白: ||| Narrator:
说话者2: ||| Speaker 2:
自然 · narration ||| Natural · narration
深沉 · male ||| Deep · male
温和 · female ||| Gentle · female
清晰 · male ||| Clear · male
柔和 · female ||| Soft · female
沉稳 · male ||| Steady · male
年轻 · clear ||| Young · clear
叙事 · mature ||| Narrative · mature
搜索音色名称、标签或 voice_id ||| Search voice name, label or voice_id
搜索名称、标签，或填入 voice_id ||| Search name, label, or enter a voice_id
搜索名称、标签或 voice_id ||| Search name, label or voice_id
搜索角色名称或音色 ||| Search character name or voice
搜索脚本内容或音色 ||| Search script text or voice
Eleven v4 · 团队版 ||| Eleven v4 · Team
前往 ElevenLabs → 头像 → API Keys 获取 ||| Get it from ElevenLabs → Profile → API Keys
已配置，留空表示不修改 ||| Configured · leave blank to keep unchanged
请输入 ElevenLabs API Key ||| Enter ElevenLabs API Key
请输入 AI 服务 API Key ||| Enter AI service API Key
ElevenLabs API Key（仅管理员可见） ||| ElevenLabs API Key (admin only)
API Key 由管理员统一配置 ||| API keys are managed by an administrator
普通账号不可查看密钥 ||| Standard accounts cannot view keys
由管理员统一配置 ||| Configured by administrator
仅管理员可见 ||| Admin only
不使用代理时留空 ||| Leave blank if not using a proxy
生成的音频会保存到此目录 ||| Generated audio is saved here
网络代理（可选） ||| Network proxy (optional)
音频输出目录 ||| Audio output folder
服务器连接 · 仅管理员配置密钥 ||| Server connections · Admin-only API keys
用于 AI 自动添加音频标签 ||| Used by AI to add audio tags automatically
LLM 配置 · AI 标签 ||| LLM Settings · AI Tags
保存连接与服务器设置 ||| Save Connection & Server Settings
管理员配置 ||| Admin configuration
已取消未保存的测试状态。 ||| Discarded unsaved test state.
未测试 · 点击测试检查连接 ||| Not tested · Click Test to check
连接测试失败 ||| Connection test failed
初始密码（至少 6 位） ||| Initial password (6+ characters)
每月点数（0 = 不限） ||| Monthly credits (0 = unlimited)
账号（小写字母 / 数字） ||| Account (lowercase letters / numbers)
输入姓名或备注 ||| Enter name or note
设置初始密码 ||| Set initial password
姓名 / 备注 ||| Name / Note
输入账号 ||| Enter account name
请输入账号后再创建 ||| Enter an account name first
账号 / 状态 ||| Account / Status
有效月份 ||| Valid month
每月点数 ||| Monthly credits
账号管理 ||| Account Management
新建账号 ||| Create Account
仅管理员 ||| Admin only
全局设置已保存 ||| Global settings saved
保存全局设置 ||| Save Global Settings
点数倍率（1 字符 = N 点） ||| Credit rate (1 char = N credits)
新账号默认每月点数 ||| Default monthly credits for new accounts
0 表示不限 ||| 0 means unlimited
全局设置 ||| Global Settings
用量统计 ||| Usage Statistics
统计表已导出（Excel 可直接打开） ||| Report exported (opens in Excel)
工作量统计.csv ||| usage_report.csv
统计表已导出 ||| Report exported
导出 CSV ||| Export CSV
可切换 2026-10 ||| Switch to 2026-10
悬停详情示例 · jianzhi01 ||| Hover detail sample · jianzhi01
音频时长 ||| Audio Duration
音频总时长 ||| Total Audio Duration
示例累计时长 ||| Sample cumulative duration
本月剩余额度 ||| Credits Left This Month
本月用量 ||| This month's usage
条生成记录 ||| generation records
生成记录 ||| Generations
全部作品 ||| All Works
实时数据 ||| Live data
导出记录 ||| Export Records
导出失败 ||| Export failed
清空历史 ||| Clear History
历史已清空 ||| History cleared
清空失败 ||| Could not clear history
这条记录没有可播放的音频 ||| This record has no playable audio
没有匹配的作品 ||| No matching works
暂无生成历史 ||| No generation history yet
试试其他关键词或音色 ||| Try another keyword or voice
新生成的音频会显示在这里 ||| New audio will appear here
全部音色 ||| All Voices
上一页 ||| Previous
下一页 ||| Next
音频预览 ||| Audio Preview
示例作品 ||| Sample work
音频播放进度 ||| Audio playback position
播放进度，点击跳转 ||| Playback position, click to seek
脚本摘录 ||| Script Excerpt
打开文件夹 ||| Open Folder
打开输出文件夹 ||| Open Output Folder
打开输出文件夹失败 ||| Could not open output folder
MP3 · 44.1 kHz · 示例音频信息 ||| MP3 · 44.1 kHz · Sample audio info
↓ 下载 ||| ↓ Download
下载音频 ||| Download Audio
音频播放失败 ||| Audio playback failed
播放失败 ||| Playback failed
暂停音频 ||| Pause audio
播放音频 ||| Play audio
生成结果 ||| Generation Result
尚无生成结果 ||| No output yet
生成语音 ||| Generate Voice
正在生成音频，请稍候… ||| Generating audio, please wait…
正在生成… ||| Generating…
生成失败 ||| Generation failed
生成中 ||| Generating
生成成功 ||| Generated
已就绪，可播放或下载。 ||| is ready to play or download.
最新提示 ||| Latest notice
暂无操作 ||| No activity yet
当前工作台的真实状态 ||| Live status of this workbench
脚本是空的，先输入内容再生成标签 ||| Script is empty. Add text before generating tags.
脚本已导出到输出文件夹 ||| Script exported to output folder
已用浏览器下载导出脚本 ||| Script downloaded through the browser
正在用 AI 生成语气标签… ||| Generating tone tags with AI…
正在按本地规则生成标签… ||| Generating tags with local rules…
标签增强失败 ||| Tag enhancement failed
增强失败，看左下角提示 ||| Enhancement failed; see the notice at bottom left
脚本已导入 ||| Script imported
脚本是空的 ||| Script is empty
配音脚本.txt ||| voice_script.txt
文本是空的，先写点台词再生成 ||| Text is empty. Write some dialogue first.
文本是空的 ||| Text is empty
文本增强失败 ||| Text enhancement failed
配音脚本 ||| Voice Script
管理角色 ||| Manage Characters
收起角色⌃ ||| Collapse Characters⌃
插入角色 ||| Insert Character
参数 › ||| Parameters ›
快捷标签 ||| Quick Tags
本地标签 ||| Local Tags
AI 标签 ||| AI Tags
选择标签生成类型 ||| Select tag generation type
集中配置角色与音色 ||| Configure Characters & Voices
＋ 添加角色 ||| + Add Character
角色名称 ||| Character Name
默认音色 ||| Default Voice
没有匹配的角色 ||| No matching characters
没有匹配的音色 ||| No matching voices
音色库还没有加载 ||| Voice library not loaded yet
正在处理文本… ||| Processing text…
立即增强当前脚本 ||| Enhance Current Script Now
把标签写回配音脚本 ||| Write tags back into the voice script
已移除正文中的所有标签 ||| Removed all tags from the text
正文中没有可移除的标签 ||| No tags to remove
移除所有标签 ||| Remove All Tags
只保留正文，不改文字 ||| Keep the text only, no wording changes
已撤销上次标签操作 ||| Undid the last tag operation
当前没有可撤销的标签操作 ||| Nothing to undo
撤销上次增强 ||| Undo Last Enhancement
回到处理前的文本 ||| Back to the pre-processing text
已切换为 AI 标签方式 ||| Switched to AI tags
已切换为本地标签方式 ||| Switched to local tags
点按钮使用当前方式，并记住选择 ||| Use the current method and remember the choice
AI 标签增强 ||| AI Tag Enhancement
自定义标签… ||| Custom tag…
稳定性 ||| Stability
相似度 ||| Similarity
风格夸张 ||| Style Exaggeration
· 速度 ||| · Speed
速度 ||| Speed
生成参数 ||| Generation Parameters
折叠生成参数 ||| Collapse generation parameters
恢复默认参数 ||| Reset to defaults
说话者增强 ||| Speaker Boost
长文本分割 ||| Long-text Splitting
高级选项 ||| Advanced options
语言代码 ||| Language code
en（可留空） ||| en (optional)
文本规范化 ||| Text normalization
随机种子 ||| Random seed
留空随机 ||| Leave blank for random
分割上限 ||| Split limit
生成模型 ||| Generation model
模型 ||| Model
服务提供商 ||| Provider
接口地址 ||| API Base URL
测试连接 ||| Test Connection
测试 LLM ||| Test LLM
保存设置 ||| Save Settings
保存失败 ||| Could not save
测试中… ||| Testing…
连接正常 ||| Connected
已连接 ||| Connected
待测试 ||| Not tested
外观主题 ||| Appearance Theme
深色 · Luminal ||| Dark · Luminal
深海军蓝 · 光晕 · 点阵 ||| Deep navy · Glow · Dot grid
默认配色 ||| Default palette
浅色 · 原版风格 ||| Light · Original style
外观主题后续提供 ||| Theme options coming soon
切换外观 ||| Switch Theme
修改密码 ||| Change Password
密码修改成功，请重新登录 ||| Password changed. Please sign in again.
密码修改失败 ||| Could not change password
当前密码 ||| Current password
新密码 ||| New password
确认新密码 ||| Confirm new password
确认修改 ||| Confirm
账号或密码不正确，请重新输入 ||| Incorrect account or password. Please try again.
欢迎回来 ||| Welcome back
登录中… ||| Signing in…
主导航 ||| Main navigation
音频预览 ||| Audio Preview
关闭音色选择 ||| Close voice picker
选择音色 ||| Select Voice
· 音色试听 ||| · Voice Preview
刷新中… ||| Refreshing…
已收藏 ||| Favorited
取消收藏 ||| Unfavorite
收藏 ||| Favorite
这个音色没有试听音频 ||| This voice has no preview audio
试听音频获取失败 ||| Could not load preview audio
试听播放失败 ||| Preview playback failed
操作反馈 ||| Activity
快捷键 ||| Shortcuts
工作台 ||| Workbench
参数展开 ||| Parameters Expanded
批量标注 ||| Batch Tagging
角色编辑 ||| Character Editing
角色管理 ||| Character Management
生成历史 ||| Generation History
连接设置 ||| Connection Settings
外观主题 ||| Appearance Theme
音色选择 ||| Voice Selection
快捷标签 ||| Quick Tags
反馈状态 ||| Feedback Status
普通账号设置 ||| Standard Account Settings
label: "配音" ||| label: "Studio"
label: "历史" ||| label: "History"
label: "连接" ||| label: "Connections"
<span>管理</span> ||| <span>Admin</span>
配音工作台 ||| Voice Studio
改密码 ||| Change Password
外观 ||| Appearance
未登录 ||| Not signed in
本地工作台 ||| Local Workbench
（管理员） |||  (Admin)
本地版 ||| Local edition
"本地" ||| "Local"
"音频" ||| "Audio"
"不限" ||| "Unlimited"
"不限额" ||| "Unlimited"
不限额 ||| Unlimited
不限 ||| Unlimited
退出 ||| Sign out
登录 ||| Sign in
清空 ||| Clear
导入 ||| Import
导出 ||| Export
完成 ||| Done
取消 ||| Cancel
刷新 ||| Refresh
插入 ||| Insert
删除 ||| Delete
角色 ||| Character
状态 ||| Status
操作 ||| Actions
账号 ||| Account
密码 ||| Password
次数 ||| Runs
点数 ||| Credits
字符 ||| Characters
合计 ||| Total
模型 ||| Model
试听 ||| Preview
停止 ||| Stop
暂停 ||| Pause
播放 ||| Play
启用 ||| Enable
停用 ||| Disable
已使用 ||| Used
未使用 ||| Unused
未设置 ||| Not set
管理员 ||| Admin
兼职 ||| Contributor
创建失败 ||| Could not create account
操作失败 ||| Action failed
修改失败 ||| Could not change password
音色列表读取失败 ||| Could not load voice list
读取配置失败 ||| Could not load settings
useRuntime 必须在 RuntimeProvider 内使用 ||| useRuntime must be used within RuntimeProvider
服务器返回异常（HTTP ${resp.status}） ||| Server returned an error (HTTP ${resp.status})
，它回的内容是： ||| — response body:
连不上服务器： ||| Cannot reach server:
/* localStorage 不可用时退化为内存态 */ ||| /* Fall back to in-memory state when localStorage is unavailable */
// 与旧工作台 app.py / server.py 的接口桥接层。 ||| // Bridge to the legacy workbench app.py / server.py API.
// - 本地版：pywebview 注入 window.pywebview.api，直接调 Api 类方法 ||| // - Local: pywebview injects window.pywebview.api and calls Api methods directly
// - 云端版：POST /api/<method> {args:[...]}，Authorization: Bearer <token> ||| // - Cloud: POST /api/<method> {args:[...]}, Authorization: Bearer <token>
// - 预览版：浏览器直接打开构建产物、无 pywebview 也无同源服务时，明确报错 ||| // - Preview: opening the build with no pywebview and no same-origin service reports a clear error
// 接口名与旧 index.html 的 call('xxx') 完全一致，后端无需改动。 ||| // Method names match call('xxx') in the legacy index.html; no backend changes needed.
// 本地桌面版为了加载 ES module，必须用 http://127.0.0.1:<port>/ 打开页面； ||| // The local desktop build must be served over http://127.0.0.1:<port>/ to load ES modules;
// 由 app_shell.py 在返回 index.html 时注入 __WB_TTS_LOCAL__ 标记， ||| // app_shell.py injects the __WB_TTS_LOCAL__ flag when serving index.html,
// 与云端中心服务（同样是 http，但无此标记）区分开。 ||| // to distinguish it from the cloud service (also http, but without the flag).
// 不能只用 location.protocol 判断，否则本地版会被误判成云端、弹登录页并且所有接口走错。 ||| // Do not rely on location.protocol alone, or the local build is mistaken for cloud and shows the login page.
// pywebview 的 js_api 可能在 bundle 执行之后才注入，等 pywebviewready / 轮询就绪再调。 ||| // pywebview's js_api may be injected after the bundle runs; wait for pywebviewready / polling.
// 音频地址：本地版走 127.0.0.1:<audio_port>；云端版 server.py 已把 url 改写成 /audio/<uid>/<file> ||| // Audio URLs: local uses 127.0.0.1:<audio_port>; cloud server.py rewrites urls to /audio/<uid>/<file>
// 本地版走同源音频路由（app_shell 静态服务转发到输出目录）： ||| // Local uses same-origin audio routing (app_shell static service proxies to the output folder):
// 跨端口的 127.0.0.1 请求在系统代理 / WebView2 环境下可能被拦，同源最稳。 ||| // Cross-port 127.0.0.1 requests may be blocked by a system proxy / WebView2; same-origin is safest.
/* 功能绑定层：全局状态提示与生成三态 */ ||| /* Binding layer: global status notices and the three generation states */
content: "在这里输入配音文本…" ||| content: "Type your voice script here…"
`全部 ${managerRoles.length}` ||| `All ${managerRoles.length}`
"没有找到匹配的音色" ||| "No voices found"
name: "旁白" ||| name: "Narrator"
name: "说话者2" ||| name: "Speaker 2"
v.category || "音色" ||| v.category || "Voice"
v.category || "默认" ||| v.category || "Default"
"""

EXTRA = ""
for _name in ("英文预览-补充映射.txt", "英文预览-补充映射2.txt", "英文预览-补充映射3.txt"):
    _extra_path = os.path.join(OUT, _name)
    if os.path.exists(_extra_path):
        EXTRA += open(_extra_path, encoding="utf-8").read() + "\n"

pairs = []
for line in (PAIRS + "\n" + EXTRA).strip().splitlines():
    if " ||| " not in line:
        continue
    k, v = line.split(" ||| ", 1)
    k, v = k.strip(), v.strip()
    if k and k not in dict(pairs):
        pairs.append((k, v))
pairs.sort(key=lambda kv: -len(kv[0]))

report = []
for rel in TARGETS:
    path = os.path.join(ROOT, rel)
    text = open(path, encoding="utf-8").read()
    hits = 0
    for k, v in pairs:
        c = text.count(k)
        if c:
            text = text.replace(k, v)
            hits += c
    open(path, "w", encoding="utf-8", newline="").write(text)
    report.append(f"{rel}: {hits} replacements")

# 剩余中文报告
left = []
han = re.compile(r"[\u4e00-\u9fa5]")
for rel in TARGETS:
    path = os.path.join(ROOT, rel)
    for i, line in enumerate(open(path, encoding="utf-8").read().splitlines(), 1):
        if not han.search(line):
            continue
        s = line.strip()
        # 开发注释（JSDoc / 行注释 / CSS 注释）不是界面文案，不计入残留；
        # 它们不渲染到页面上，也不影响构建。
        if s.startswith(("//", "/*", "*", "*/", "{/*")) or s.endswith("*/"):
            continue
        left.append(f"{rel}:{i}: {line.strip()[:160]}")

# 术语表草稿
glossary = ["# 中英术语表（预览版草稿）", "",
            "> 由 `英文预览-替换.py` 导出，按界面模块分组前的原始映射；业务术语待你 / 声音导演定稿。", "",
            "| 中文 | English |", "| --- | --- |"]
for k, v in pairs:
    glossary.append(f"| {k.replace('|', '\\|')} | {v.replace('|', '\\|')} |")
open(os.path.join(OUT, "英文预览-术语表.md"), "w", encoding="utf-8").write("\n".join(glossary) + "\n")
open(os.path.join(OUT, "英文预览-剩余中文.txt"), "w", encoding="utf-8").write("\n".join(left) + "\n")

print("\n".join(report))
print(f"\n剩余含中文的行: {len(left)}")
print(f"映射条数: {len(pairs)}")
