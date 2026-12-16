const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');
// ESLint already depends on js-yaml. Only this host API stand-in uses it;
// production uses Obsidian's own YAML functions and adds no YAML dependency.
const moment = require(require.resolve('moment', { paths: [path.dirname(require.resolve('obsidian/package.json'))] }));
const yaml = require(require.resolve('js-yaml', { paths: [path.dirname(require.resolve('eslint/package.json'))] }));
const bundle = esbuild.buildSync({
	stdin: { contents: 'export * from "./src/constants"; export * from "./src/article"; export * from "./src/protocol"; export * from "./src/post-source"; export * from "./src/media"; export * from "./src/media-size"; export * from "./src/note-template"; export * from "./src/template-editor"; export { default as Plugin } from "./src/main"; export { ClipPostModal, ExistingPostModal, ShareTagsModal, ShortLinkModal, liftAboveKeyboard } from "./src/modal"; export { UpdateSavedPostsModal } from "./src/update-modal"; export * from "./src/short-links"; export * from "./src/progress"; export * from "./src/tag-suggest"; export * from "./src/link-cover"; export * from "./src/update-filter"; export { XClipperSettingTab } from "./src/settings-tab"; export * from "./src/tabs"; export * from "./src/value-suggest"; export * from "./src/errors"; export * from "./src/app-state"; export * from "./src/pending";', resolveDir: path.resolve(__dirname, '..') },
	bundle: true, write: false, format: 'cjs', platform: 'node', external: ['obsidian'],
}).outputFiles[0].text;

function harness() {
	const notices = [], noticeObjects = [], widgets = [], renderCalls = [], headings = [];
	class Element {
		constructor() {
			this.children = []; this.classes = new Set(); this.events = {}; this.attributes = {};
			this.ownerDocument = { createElement: () => new Element() };
			this.classList = { add: (...names) => names.forEach(n => this.classes.add(n)), remove: (...names) => names.forEach(n => this.classes.delete(n)), toggle: (name, on) => { if (on) this.classes.add(name); else this.classes.delete(name); } };
		}
		createDiv(options = {}) { return this.createEl('div', options); }
		createSpan(options = {}) { return this.createEl('span', options); }
		createEl(tag, options = {}) { const el = new Element(); el.parent = this; el.tag = tag; el.text = options.text || ''; Object.assign(el.attributes, options.attr || {}); if (options.attr?.type) el.type = options.attr.type; for (const c of (options.cls || '').split(' ')) if (c) el.classes.add(c); this.children.push(el); return el; }
		setText(text) { this.text = text; } appendText(text) { this.text = (this.text ?? '') + text; }
		setAttribute(key, value) { this.attributes[key] = value; }
		removeAttribute(key) { delete this.attributes[key]; }
		toggle(show) { this.hidden = !show; }
		remove() { if (this.parent) this.parent.children = this.parent.children.filter(el => el !== this); }
		get childElementCount() { return this.children.length; }
		show() { this.hidden = false; }
		hide() { this.hidden = true; }
		addEventListener(name, callback) { this.events[name] = callback; }
		querySelectorAll(selector) { return this.children.flatMap(el => [...(el.classes.has(selector.slice(1)) ? [el] : []), ...el.querySelectorAll(selector)]); }
		empty() { this.children = []; }
		replaceChildren(...children) { this.children = children; }
	}
	class Text {
		constructor() { this.inputEl = new Element(); this.kind = 'text'; widgets.push(this); }
		setValue(value) { this.value = value; return this; }
		setPlaceholder(value) { this.placeholder = value; return this; }
		onChange(callback) { this.change = callback; return this; }
		setDisabled(value) { this.disabled = value; return this; }
		async input(value) { this.value = value; await this.change?.(value); }
	}
	class Button {
		constructor() { this.kind = 'button'; this.buttonEl = { click: () => this.click?.() }; widgets.push(this); }
		setIcon() { return this; } setTooltip() { return this; } setCta() { return this; } setWarning() { this.warning = true; return this; }
		setButtonText(text) { this.label = text; return this; }
		setDisabled(value) { this.disabled = value; return this; }
		onClick(callback) { this.click = callback; return this; }
	}
	class Dropdown extends Text {
		constructor() { super(); this.kind = 'dropdown'; this.selectEl = this.inputEl; }
		addOption() { return this; }
	}
	class Setting {
		constructor(container) { this.settingEl = container?.createDiv ? container.createDiv() : new Element(); }
		setName(name) { this.name = name; return this; } setDesc() { return this; }
		setHeading() { this.heading = true; headings.push(this.name); return this; }
		addText(callback) { const input = new Text(); input.setting = this.name; input.row = this; callback(input); return this; }
		addTextArea(callback) { const input = new Text(); input.kind = 'textarea'; input.setting = this.name; input.row = this; callback(input); return this; }
		addButton(callback) { const button = new Button(); callback(button); return this; }
		addToggle(callback) { const input = new Text(); input.kind = 'toggle'; input.setting = this.name; input.row = this; callback(input); return this; }
		addDropdown(callback) { const input = new Text(); input.kind = 'dropdown'; input.setting = this.name; input.row = this; input.addOption = () => input; callback(input); return this; }
	}
	class Component { load() { this.loaded = true; this.onload?.(); } unload() { this.unloaded = true; this.onunload?.(); } }
	class ItemView extends Component { constructor(leaf) { super(); this.leaf = leaf; this.app = leaf.app; this.contentEl = new Element(); } }
	class Modal { constructor(app) { this.app = app; this.contentEl = new Element(); this.modalEl = new Element(); } setTitle() {} open() { if (!this.opened) { this.opened = true; this.closed = false; this.onOpen?.(); } } close() { this.opened = false; this.closed = true; this.onClose?.(); } }
	class TFolder { constructor(path) { this.path = path; this.children = []; } }
	class TFile { constructor(path, content) { this.path = path; this.name = path.split('/').pop(); this.extension = this.name.split('.').pop(); this.basename = this.name.replace(/\.[^.]*$/, ''); this.content = content; this.stat = { ctime: ++fileClock, mtime: fileClock }; } }
	let fileClock = Date.UTC(2026, 5, 1);
	const files = new Map([['/', new TFolder('/')]]);
	const operations = [];
	const stored = new Map();
	const vault = {
		configDir: '.obsidian',
		adapter: { stored, exists: async path => stored.has(path), read: async path => { if (!stored.has(path)) throw Error('missing'); return stored.get(path); }, write: async (path, data) => { stored.set(path, data); }, remove: async path => { stored.delete(path); } },
		getAbstractFileByPath: path => files.get(path),
		getMarkdownFiles: () => [...files.values()].filter(f => f instanceof TFile && f.extension === 'md'),
		getAllLoadedFiles: () => [...files.values()],
		cachedRead: async file => file.content,
		createFolder: async path => { operations.push(['mkdir', path]); if (files.has(path)) throw Error('exists'); return insert(new TFolder(path)); },
		create: async (path, content) => { operations.push(['note', path]); if (vault.failNote) throw Error('disk full'); if (files.has(path)) throw Error('exists'); return insert(new TFile(path, content)); },
		createBinary: async (path, content) => { operations.push(['binary', path]); if (vault.failBinary) throw Error('disk full'); if (files.has(path)) throw Error('exists'); return insert(new TFile(path, content)); },
		delete: async file => { operations.push(['delete', file.path]); if (file instanceof TFolder && file.children.length) throw Error('not empty'); files.delete(file.path); file.parent.children = file.parent.children.filter(f => f !== file); },
	};
	function insert(file) {
		const parentPath = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '/';
		const parent = files.get(parentPath);
		if (!(parent instanceof TFolder)) throw Error('parent missing');
		file.parent = parent; parent.children.push(file); files.set(file.path, file); return file;
	}
	const frontmatter = content => { const m = typeof content === 'string' && content.match(/^---\n([\s\S]*?)\n---/); try { return m ? yaml.load(m[1]) : undefined; } catch { return undefined; } };
	// Link resolution like Obsidian's: full path, path without ".md", or a unique file name.
	const linkDest = linkpath => files.get(linkpath) instanceof TFile ? files.get(linkpath) : files.get(`${linkpath}.md`) || [...files.values()].find(f => f instanceof TFile && (f.name === linkpath || f.name === `${linkpath}.md`)) || null;
	const metadataCache = {
		getFileCache: file => ({ frontmatter: frontmatter(file.content) }),
		getFirstLinkpathDest: linkpath => linkDest(linkpath),
		set resolvedLinks(value) { this.override = value; },
		get resolvedLinks() {
			if (this.override) return this.override;
			const result = {};
			for (const file of files.values()) {
				if (!(file instanceof TFile) || file.extension !== 'md' || typeof file.content !== 'string') continue;
				result[file.path] = {};
				for (const m of file.content.matchAll(/\[\[([^\]|#^\n]+)/g)) { const dest = linkDest(m[1].trim()); if (dest) result[file.path][dest.path] = (result[file.path][dest.path] || 0) + 1; }
			}
			return result;
		},
	};
	vault.modify = async (file, content) => { operations.push(['modify', file.path]); file.content = content; };
	vault.modifyBinary = async (file, content) => { operations.push(['modifyBinary', file.path]); file.content = content; };
	vault.process = async (file, fn) => { operations.push(['process', file.path]); file.content = fn(file.content); return file.content; };
	const fileManager = {
		renameFile: async (file, path) => {
			operations.push(['rename', file.path, path]); if (files.has(path)) throw Error('exists');
			const from = file.path.replace(/\.md$/, ''), to = path.replace(/\.md$/, '');
			files.delete(file.path); file.parent.children = file.parent.children.filter(f => f !== file);
			file.path = path; file.name = path.split('/').pop(); file.basename = file.name.replace(/\.md$/, ''); insert(file);
			for (const other of files.values()) if (other instanceof TFile && typeof other.content === 'string') other.content = other.content.split(`[[${from}`).join(`[[${to}`);
		},
		processFrontMatter: async (file, fn) => {
			operations.push(['frontmatter', file.path]);
			const m = file.content.match(/^---\n([\s\S]*?)\n---\n?/), data = (m && yaml.load(m[1])) || {};
			fn(data); file.content = `---\n${yaml.dump(data, { lineWidth: -1 })}---\n${m ? file.content.slice(m[0].length) : file.content}`;
		},
		trashFile: async file => { operations.push(['trash', file.path]); files.delete(file.path); file.parent.children = file.parent.children.filter(f => f !== file); } };
	const app = { vault, metadataCache, fileManager, workspace: { getLeaf: () => ({ openFile: async file => { operations.push(['open', file.path]); if (app.failOpen) throw Error('open failed'); } }) } };
	let request = async () => { throw Error('unexpected network'); };
	const menus = [];
	const clipboard = { readText: async () => '', writeText: async text => { operations.push(['clipboard', text]); } };
	class BasePlugin { constructor() { this.app = app; this.manifest = { id: 'x-clipper', dir: '.obsidian/plugins/x-clipper' }; } async loadData() { return this.savedData; } async saveData(value) { if (this.failSettings) throw Error('settings failed'); this.savedData = value; } }
	const mock = { Plugin: BasePlugin, PluginSettingTab: class { constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = new Element(); } }, Modal, Component, ItemView, Platform: { isDesktopApp: true }, MarkdownRenderer: { render: async (app, markdown, target, path, owner) => { renderCalls.push({ markdown, path, owner }); if (app.renderHook) await app.renderHook(markdown); target.createEl('div', { text: markdown }); } }, Setting, TextComponent: Text, TextAreaComponent: Text, DropdownComponent: Dropdown, ButtonComponent: Button, TFolder, TFile,
		AbstractInputSuggest: class { constructor(app, inputEl) { this.app = app; this.inputEl = inputEl; this.closed = 0; } open() {} close() { this.closed++; } },
		parseFrontMatterTags: fm => { const tags = fm?.tags; return tags ? [].concat(tags).flatMap(tag => String(tag).split(/[\s,]+/)).filter(Boolean).map(tag => tag.startsWith('#') ? tag : `#${tag}`) : null; },
		Menu: class { constructor() { this.items = []; menus.push(this); } addItem(callback) { const item = { setTitle(title) { this.title = title; return this; }, setIcon(icon) { this.icon = icon; return this; }, onClick(fn) { this.click = fn; return this; } }; callback(item); this.items.push(item); return this; } showAtMouseEvent() { this.shown = true; } },
		setIcon: (el, icon) => { el.icon = icon; },
		getAllTags: cache => { const tags = cache.frontmatter?.tags; return tags ? [].concat(tags).map(tag => `#${tag}`) : null; },
		Notice: class { constructor(message) { notices.push(message); noticeObjects.push(this); this.messageEl = new Element(); } hide() { this.hidden = true; } }, addIcon() {}, normalizePath: path => path.replace(/\\/g, '/').replace(/\/+/g, '/'),
		parseYaml: value => yaml.load(value), stringifyYaml: value => yaml.dump(value, { lineWidth: -1 }), requestUrl: options => request(options), moment,
	};
	const module = { exports: {} };
	vm.runInNewContext(bundle, { module, exports: module.exports, require: name => { if (name === 'obsidian') return mock; throw Error(name); }, URL, Date, setTimeout, clearTimeout, console, AbortController, navigator: { clipboard } });
	// Re-clipping a saved post asks to update or skip; tests skip unless they answer.
	const askToUpdateExisting = module.exports.Plugin.prototype.askToUpdateExisting;
	module.exports.Plugin.prototype.askToUpdateExisting = async function () { return false; };
	// Translations (on by default) change the post API URLs; tests that need them turn them on.
	class Plugin extends module.exports.Plugin { constructor(...args) { super(...args); this.settings.translatePosts = false; } async loadSettings() { await super.loadSettings(); if (!('translatePosts' in (this.savedData || {}))) this.settings.translatePosts = false; } }
	return { ...module.exports, Plugin, askToUpdateExisting, menus, app, vault, files, operations, notices, noticeObjects, widgets, headings, clipboard, TFile, TFolder, Element, mock, renderCalls, insert, frontmatter, setRequest: fn => { request = fn; }, get request() { return request; } };
}
function plain(value) { return JSON.parse(JSON.stringify(value)); }
function post(overrides = {}) { return { id: '123456789', url: 'https://x.com/alice/status/123456789', authorName: 'Alice', authorScreenName: 'alice', authorUrl: 'https://x.com/alice', text: 'A post about #tools', media: [], ...overrides }; }
function note(p = post(), overrides = {}) { return { post: p, media: [], manualTags: ['bookmarks'], autoTags: ['tools'], savedAt: new Date('2026-01-01T12:00:00Z'), ...overrides }; }
module.exports = { harness, plain, post, note };
