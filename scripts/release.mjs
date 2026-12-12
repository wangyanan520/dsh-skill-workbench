#!/usr/bin/env node
/**
 * 发版一条龙：机械步骤全自动，两道人把关。
 *
 * 人负责（脚本不代劳）：
 *   1) CHANGELOG.md 写清楚本版本改了什么——脚本只检查"有没有写"，不替你编内容；
 *   2) 发布前先 --dry-run 预演一遍，确认无误再去掉参数真发。
 * 机器负责其余全部：前置检查 → 门禁 → 打包核对 → 升版本 → publish →
 * 等 registry 真正生效 → 生成索引 → 提交 push → 打 tag。
 *
 * 用法：
 *   NPM_TOKEN=<带 bypass 2FA 的令牌> node scripts/release.mjs <版本号> --dry-run  # 预演，不改任何东西
 *   NPM_TOKEN=<令牌> node scripts/release.mjs <版本号>                            # 真正发布
 *
 * 安全：
 *   - 令牌只从 NPM_TOKEN 环境变量读，绝不写进本文件、npmrc 或任何落盘文件；
 *     它只在 publish 那一刻经命令行参数传给 npm，进程结束即消失。
 *   - 本脚本不做 GitHub Release / 社区收录 PR：那需要人判断描述是否属实、要 gh 登录，
 *     发布成功后脚本会打印提醒。
 *
 * 顺序不可颠倒（见 docs/PUBLISH.md）：publish 成功 → 索引 → tag，
 * 因为 build-market-index.mjs 从 registry 读 dist-tags.latest，提前跑会写进旧版本。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DRY = process.argv.includes('--dry-run');
const REGISTRY = 'https://registry.npmjs.org';

function argValue(flag) {
  const at = process.argv.indexOf(flag);
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : null;
}

// 只接受 x.y.z，防止把形如 "; rm ..." 的东西拼进命令或 tag。
const VERSION = (() => {
  const raw = process.argv[2];
  if (!raw || /^-/.test(raw)) return null;
  return /^\d+\.\d+\.\d+$/.test(raw) ? raw : null;
})();

function fail(msg) {
  console.error(`\n✗ 中止：${msg}`);
  process.exit(1);
}

function step(n, total, title) {
  console.log(`\n===== [${n}/${total}] ${title} =====`);
}

/** 执行命令；任何非 0 退出都中止。命令与输出原样打印（令牌参数会被打码）。 */
function run(cmd, args, extra = {}) {
  const shown = [cmd, ...args].map((a) => (a.startsWith('--//registry') ? '--//registry...:***' : a)).join(' ');
  console.log(`$ ${shown}`);
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', ...extra });
  if (res.error) fail(`命令无法执行：${res.error.message}`);
  if (res.status !== 0) fail(`命令失败（退出码 ${res.status}）：${shown}`);
}

/** 执行命令并抓 stdout；非 0 中止。 */
function capture(cmd, args) {
  const shown = [cmd, ...args].map((a) => (a.startsWith('--//registry') ? '--//registry...:***' : a)).join(' ');
  const res = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    fail(`命令失败：${shown}\n${(res.stderr || '').trim()}`);
  }
  return String(res.stdout || '').trim();
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const NAME = pkg.name;
const TOTAL = 9;

if (!VERSION) {
  fail('用法：node scripts/release.mjs <版本号> [--dry-run]\n版本号须为 x.y.z（如 0.4.3）；--dry-run 只检查不发布。');
}

console.log(`发版目标：${NAME}@${VERSION}${DRY ? '（DRY-RUN 预演，不会改任何东西）' : ''}`);

// ---- 1. 前置：分支 / 工作区 / 版本未被占用 / CHANGELOG 已写 ----
step(1, TOTAL, '前置检查');

const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'main') fail(`当前分支是 ${branch}，须在 main 上发版`);

const dirty = capture('git', ['status', '--porcelain']);
if (dirty) fail(`工作区不干净，先提交或暂存改动：\n${dirty}`);

if (VERSION === pkg.version) fail(`目标版本 ${VERSION} 与 package.json 当前版本相同`);

const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
// 版本后允许任意非数字/非点的收尾：项目惯例是全角括号日期（## 0.4.2（2026-12-12）），
// 同时防止 0.4.1 误匹配到 0.4.10。
const versionHeading = new RegExp(`^##\\s+${VERSION.replace(/\./g, '\\.')}(?![\\d.])`, 'm');
if (!versionHeading.test(changelog)) {
  fail(`CHANGELOG.md 缺少 "## ${VERSION}" 条目——这是人写的活，请先补上再发`);
}

// 目标版本不能被 registry 占用（重复 publish 会被拒）
let meta;
try {
  const res = await fetch(`${REGISTRY}/${encodeURIComponent(NAME)}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  meta = await res.json();
} catch (e) {
  fail(`读取 npm 元数据失败：${e.message}（检查网络/--registry）`);
}
if (meta.versions && meta.versions[VERSION]) {
  fail(`registry 上 ${NAME}@${VERSION} 已存在，不能重复发布；请升版本号`);
}
console.log(`✓ 分支 main、工作区干净、版本 ${VERSION} 未被占用、CHANGELOG 已写`);

// ---- 2. 令牌检查（不打印令牌本体） ----
step(2, TOTAL, 'npm 凭据检查');
const token = process.env.NPM_TOKEN;
if (!token) {
  fail('缺少 NPM_TOKEN 环境变量。请提供一个"绕过 2FA"的 granular token：\nNPM_TOKEN=<令牌> node scripts/release.mjs <版本> [--dry-run]\n令牌不会被写入任何文件。');
}
if (token.length < 10) fail('NPM_TOKEN 看起来过短，请确认是完整令牌');
// whoami 用同一令牌验证有效性；令牌经参数传入，打印时打码。
const authArg = `--//registry.npmjs.org/:_authToken=${token}`;
const who = capture('npm', ['whoami', '--registry', REGISTRY, authArg]);
console.log(`✓ npm 登录有效：${who}`);

// ---- 3. 门禁全套 ----
step(3, TOTAL, '发版前门禁（全绿才继续）');
run('node', ['--check', 'client.js']);
run('node', ['--check', 'host/routes.js']);
run('npm', ['run', 'selftest']);
run('npm', ['run', 'check:contrast']);
run('npm', ['run', 'test:page']);
run('npm', ['run', 'audit:zh:ci']);
run('git', ['diff', '--check']);
console.log('✓ 门禁全部通过');

// ---- 4. 打包核对（机器比对清单，不靠肉眼） ----
step(4, TOTAL, '打包清单核对');
const packRaw = capture('npm', ['pack', '--dry-run', '--json']);
let packFiles;
try {
  const parsed = JSON.parse(packRaw);
  packFiles = (parsed[0] && parsed[0].files || []).map((f) => f.path);
} catch (e) {
  fail(`解析 npm pack --json 失败：${e.message}`);
}
const REQUIRED = ['index.js', 'client.js', 'cordis.patch.yml', 'assets/icon.svg', 'locale/zh.json', 'locale/en.json'];
const FORBIDDEN_PREFIX = ['scripts/', 'test/'];
for (const f of REQUIRED) {
  if (!packFiles.includes(f)) fail(`打包清单缺少必需文件：${f}`);
}
for (const f of packFiles) {
  if (FORBIDDEN_PREFIX.some((p) => f.startsWith(p))) fail(`打包清单含不该发布的文件：${f}`);
}
if (packFiles.includes('host/selftest.mjs')) fail('打包清单含 host/selftest.mjs，应被排除');
console.log(`✓ 打包清单核对通过（${packFiles.length} 个文件，必需齐全、无脚本/测试）`);

// DRY-RUN 到这里为止：上面全是只读检查，到此退出才能保证"预演不改任何东西"。
if (DRY) {
  console.log('\n===== DRY-RUN 结束：检查全部通过 =====');
  console.log('未升版本、未发布、未改任何文件。去掉 --dry-run 并带 NPM_TOKEN 再跑即可真正发布。');
  process.exit(0);
}

// ---- 5. 升版本（同步 package.json + package-lock.json） ----
step(5, TOTAL, '升版本号到 ' + VERSION);
run('npm', ['version', VERSION, '--no-git-tag-version']);
const lockVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')).version;
if (lockVersion !== VERSION) fail(`package-lock.json 版本 ${lockVersion} 未同步到 ${VERSION}`);
run('git', ['add', 'package.json', 'package-lock.json']);
run('git', ['commit', '-m', `chore(release): bump version to ${VERSION}`]);
console.log('✓ 版本已同步并提交');

// ---- 6. publish ----
step(6, TOTAL, '发布到 npm（不可逆，确认版本与清单）');
run('npm', ['publish', '--access', 'public', '--registry', REGISTRY, authArg]);
console.log('registry 已受理（HTTP 202），等待同步生效……');

// ---- 7. 等待真正生效（202 不等于发布成功，绝不重发） ----
step(7, TOTAL, '等待 registry 生效');
const TIMEOUT_MS = 6 * 60 * 1000;
const deadline = Date.now() + TIMEOUT_MS;
let live = false;
while (Date.now() < deadline) {
  try {
    const vr = await fetch(`${REGISTRY}/${encodeURIComponent(NAME)}/${VERSION}`);
    const tr = await fetch(`${REGISTRY}/${encodeURIComponent(NAME)}?write=true`, { headers: { accept: 'application/json' } });
    const t = await tr.json();
    if (vr.status === 200 && t['dist-tags'] && t['dist-tags'].latest === VERSION) {
      live = true;
      break;
    }
  } catch (e) {
    //  propagated yet，继续等
  }
  await new Promise((r) => setTimeout(r, 10000));
}
if (!live) {
  fail('等待 6 分钟仍未生效。请手动回读确认，不要立即重发同一版本（会被拒）。');
}
console.log(`✓ registry 已生效：${NAME}@${VERSION} 可访问且为 latest`);

// ---- 8. 生成索引 + 提交 push ----
step(8, TOTAL, '生成市场索引并提交 push');
run('node', ['scripts/build-market-index.mjs']);
run('git', ['add', 'market/index.json']);
run('git', ['commit', '-m', `chore: refresh market index for ${VERSION}`]);
run('git', ['push', 'origin', 'main']);
console.log('✓ 索引已生成并提交推送');

// ---- 9. 打 tag ----
step(9, TOTAL, '打 tag 并推送');
run('git', ['tag', '-a', `v${VERSION}`, '-m', `v${VERSION}`]);
run('git', ['push', 'origin', `v${VERSION}`]);
console.log('✓ tag 已推送');

console.log(`\n========== 发版完成：${NAME}@${VERSION} ==========`);
console.log('还需人工处理：');
console.log('  1) GitHub Release：gh auth status || gh auth login；用 CHANGELOG 本版本段落作正文建 Release');
console.log('  2) docs/PUBLISH.md 第 5 行的 npm 最新版本号改成 ' + VERSION);
console.log('  3) 社区收录 PR（如首次收录或需更新）：见 docs/PUBLISH.md §一');
