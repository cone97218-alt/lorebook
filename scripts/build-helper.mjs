import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const tmpDir = path.join(distDir, '_helper_tmp');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';

function run(cmd, args) {
  // Windows 下 shell 模式不会自动为含空格路径加引号，这里手动补齐
  const safeArgs = args.map(arg => (/\s/.test(arg) ? `"${arg}"` : arg));
  execFileSync(cmd, safeArgs, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

// 1. 构建 IIFE 单文件产物与合并后的 CSS
run('npx', ['vite', 'build', '--config', 'vite.helper.config.ts']);

const jsPath = path.join(tmpDir, 'bundle.js');
const cssPath = path.join(tmpDir, 'bundle.css');

if (!fs.existsSync(jsPath)) {
  throw new Error(`Missing build output: ${jsPath}`);
}

const rawJs = fs.readFileSync(jsPath, 'utf8');
const rawCss = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';

// 2. 计算构建哈希（基于 JS + CSS 内容）
const buildHash = crypto
  .createHash('sha256')
  .update(rawJs)
  .update('\n/*CSS*/\n')
  .update(rawCss)
  .digest('hex')
  .slice(0, 10);

const jsWithHash = rawJs.replaceAll('__FLUENT_LOREBOOK_BUILD_HASH_PLACEHOLDER__', buildHash);

// 3. 拼装成单个零外部依赖、内联 CSS 的自执行脚本
const finalBundle = [
  `/*! Fluent Lorebook Helper Bundle v${version} (${buildHash}) */`,
  `(function(){`,
  `var __h=(typeof window!=="undefined"&&window.parent&&window.parent!==window)?window.parent:window;`,
  `__h.__FLUENT_LOREBOOK_INLINE_CSS__=${JSON.stringify(rawCss)};`,
  `})();`,
  jsWithHash,
].join('\n');

const outBundlePath = path.join(distDir, 'fluent-lorebook.bundle.js');
const outVersionPath = path.join(distDir, 'version.json');

fs.writeFileSync(outBundlePath, finalBundle, 'utf8');
fs.writeFileSync(
  outVersionPath,
  JSON.stringify(
    {
      name: 'fluent-lorebook',
      version,
      buildHash,
      updatedAt: new Date().toISOString(),
      size: Buffer.byteLength(finalBundle, 'utf8'),
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

// 4. 清理临时目录
fs.rmSync(tmpDir, { recursive: true, force: true });

// 5. Fail-Fast 语法校验：杜绝有语法错误的 bundle 推送到远端
run('node', ['--check', outBundlePath]);

const loaderPath = path.join(distDir, 'fluent-lorebook.loader.js');
if (fs.existsSync(loaderPath)) {
  run('node', ['--check', loaderPath]);
}

const kb = (Buffer.byteLength(finalBundle, 'utf8') / 1024).toFixed(1);
console.log(`[build-helper] OK -> dist/fluent-lorebook.bundle.js (${kb} KB, hash: ${buildHash})`);
