// 用真实 React + react-test-renderer 渲染 dsh-skill-workbench 管理页，
// 数据走运行中 App 的真实 HTTP API（默认 http://127.0.0.1:51825，可用 DSH_PLUGIN_ORIGIN 覆盖）。
import fs from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const CLIENT_PATH = decodeURIComponent(new URL('../client.js', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const ORIGIN = (process.env.DSH_PLUGIN_ORIGIN || 'http://127.0.0.1:51825').replace(/\/+$/, '') + '/';

const source = fs.readFileSync(CLIENT_PATH, 'utf8');
let moduleRecord = null;

const storage = (() => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
  };
})();

const sandbox = {
  window: {
    __ModuleLoader__: {
      load(record) {
        moduleRecord = record;
      },
    },
    location: { pathname: '/', href: ORIGIN },
  },
  document: {
    documentElement: { lang: 'zh-CN' },
    // 详情页聚焦标题的 setTimeout 会调用这两个方法；真实宿主有 layout 服务，sandbox 里给空实现。
    querySelector: () => null,
    getElementById: () => null,
  },
  navigator: { language: 'zh-CN', languages: ['zh-CN'] },
  localStorage: storage,
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  queueMicrotask,
  URL,
  TextEncoder,
  TextDecoder,
  AbortController,
  fetch: (path, options) => fetch(new URL(path, ORIGIN), options),
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: 'client.js' });

const assert = (cond, label) => {
  if (!cond) {
    console.error('FAIL - ' + label);
    process.exitCode = 1;
  } else {
    console.log('ok - ' + label);
  }
};

assert(moduleRecord !== null, 'client.js 调用 window.__ModuleLoader__.load');
assert(moduleRecord && moduleRecord.id === 'dsh-skill-workbench', '模块 id 正确');

// 计数与分类名从真实 /list 取，不写死技能集：本机技能数、翻译覆盖、分类名都可能与发版时不同。
const listRes = await fetch(new URL('api/dsh-skill-workbench/list', ORIGIN));
const listBody = await listRes.json();
const liveSkills = Array.isArray(listBody.skills) ? listBody.skills : [];
const liveCategories = Array.isArray(listBody.categories) ? listBody.categories : [];
const liveTotal = liveSkills.length;
const translatedSkills = liveSkills.filter((skill) => skill.zh && skill.zh.name);
const translatedCategoryIds = new Set(translatedSkills.map((skill) => skill.zh.category).filter(Boolean));
const translatedCategoryNames = liveCategories.filter((category) => translatedCategoryIds.has(category.id)).map((category) => category.zh);
assert(liveTotal > 0, '真实 /list 返回技能（' + liveTotal + ' 条）');
assert(translatedSkills.length > 0, '真实 /list 有已翻译技能（' + translatedSkills.length + ' 条）');

const plugin = moduleRecord.factory((id) => {
  if (id === 'react') return React;
  throw new Error('unexpected require: ' + id);
});

const registered = [];
const fakeCtx = {
  get() {
    return undefined;
  },
  locale: {
    register: () => () => {},
    bind: () => (key) => key,
  },
  slots: {
    inject: (name, cb) => {
      try {
        cb();
      } catch (error) {
        console.error('slot inject failed: ' + name, error);
      }
      return () => {};
    },
    register: (options, Component) => {
      registered.push({ options, Component });
      return () => {};
    },
  },
  effect: (cb) => {
    try {
      cb();
    } catch (error) {
      /* ignore */
    }
  },
};

plugin.apply(fakeCtx);
const main = registered.find((item) => item && item.options && item.options.name === 'main');
assert(!!main, '注册 main 页面组件');
const side = registered.find((item) => item && item.options && item.options.name === 'sidebar.panellist');
assert(!!side && side.options.label().length >= 2, '注册侧栏入口，label=' + (side && side.options.label && side.options.label()));

let renderer = null;
await act(async () => {
  renderer = TestRenderer.create(React.createElement(main.Component, {}));
  await new Promise((resolve) => setTimeout(resolve, 800));
});

let text = JSON.stringify(renderer.toJSON());
assert(text.includes('技能管理'), '页面标题显示「技能管理」');
assert(!text.includes('加载中…'), '加载完成（无加载中占位）');
assert(text.includes('共 ' + liveTotal + ' 条'), '属性列表显示「共 ' + liveTotal + ' 条」');
assert(text.includes('全网调研'), '中文显示名（agent-reach → 全网调研）渲染成功');
assert(text.includes('编辑 ›'), '每行有「编辑 ›」提示');
assert(text.includes('中文覆盖'), '覆盖率卡片渲染');
assert(text.includes('/agent-reach'), '行内保留英文 token /agent-reach');
assert(translatedCategoryNames.length > 0, '真实 /list 有已翻译技能的分类（' + translatedCategoryNames.join('、') + '）');
for (const categoryName of translatedCategoryNames.slice(0, 2)) {
  assert(text.includes(categoryName), '卡片列表有中文分类分组头（' + categoryName + '）');
}
assert(text.includes('未翻译'), '未翻译技能归入「未翻译」分组');
assert(text.includes('全部分类'), '工具栏有分类筛选下拉（全部分类）');


const rows = renderer.root.findAll((node) => node.type === 'a' && node.props && node.props['data-skw-row']);
assert(rows.length >= liveTotal, '卡片行数量 >= 真实技能数（实际 ' + rows.length + '，技能 ' + liveTotal + ' 条）');

await act(async () => {
  rows[0].props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 100));
});
text = JSON.stringify(renderer.toJSON());
assert(text.includes('显示名称（中文名）'), '点击卡片打开详情，出现「显示名称（中文名）」');
assert(text.includes('采用原文说明'), '详情页有「采用原文说明」按钮');

const nameInput = renderer.root.findAll((node) => node.type === 'input').find((node) => node.props && node.props.value !== undefined);
assert(!!nameInput, '详情页有可编辑的显示名称 input');

await act(async () => {
  renderer.unmount();
});
console.log(process.exitCode ? 'RENDER TEST FAILED' : 'RENDER TEST ALL GREEN');
process.exit(process.exitCode || 0);
