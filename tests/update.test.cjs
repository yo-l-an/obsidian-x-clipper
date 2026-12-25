const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain } = require('./helpers.cjs');

const image = { status: 200, headers: { 'Content-Type': 'image/jpeg' }, arrayBuffer: new ArrayBuffer(4) };
const notes = h => h.vault.getMarkdownFiles();
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

// Posts 42 (quoting 40) and 43, with text that can change between calls; `gone` posts answer 404.
function api(h, state) {
	const author = name => ({ name, screen_name: name.toLowerCase() });
	const tweet = id => ({
		40: { id: '40', url: 'https://x.com/carol/status/40', text: `The original ${state.version}`, author: author('Carol'), media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/q.jpg' }] } },
		42: { id: '42', url: 'https://x.com/alice/status/42', text: `My take ${state.version}`, author: author('Alice'), media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/a.jpg' }] }, quote: { id: '40', url: 'https://x.com/carol/status/40', text: 'The original', author: author('Carol') } },
		43: { id: '43', url: 'https://x.com/bob/status/43', text: `Also this ${state.version}`, author: author('Bob') },
	})[id];
	h.setRequest(async ({ url }) => {
		const id = url.match(/status\/(\d+)/)?.[1];
		if (/api\.(fx|vx)twitter/.test(url)) return state.gone.includes(id) ? { status: 404, json: { code: 404 } } : { status: 200, json: { tweet: tweet(id) } };
		return image;
	});
}

async function saved() {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	const state = { version: 'v1', gone: [] }; api(h, state);
	await plugin.clipPost('https://x.com/alice/status/42', false, '#mine');
	await plugin.clipPost('https://x.com/bob/status/43', false, '#other');
	const asked = [];
	plugin.askToUpdateSavedPosts = async notes => { asked.push([notes.length, notes.filter(n => n.facts.quoted).length]); return plugin.answer === false ? null : { notes: plugin.choose ? notes.filter(plugin.choose) : notes, media: plugin.media ?? { images: true, videos: true, covers: true } }; };
	return { h, plugin, state, asked };
}

test('Update saved posts rewrites every saved note in place, quoted posts first, keeping tags and links', async () => {
	const { h, plugin, state, asked } = await saved();
	assert.equal(notes(h).length, 3);
	const before = new Map(notes(h).map(file => [file, file.path]));
	const main = notes(h).find(f => f.content.includes('My take'));
	main.content += '\nMY EDIT';
	state.version = 'v2';
	const order = []; const modify = h.vault.modify; h.vault.modify = async (file, content) => { order.push(file.basename); return modify(file, content); };
	await plugin.updateSavedPosts();
	assert.deepEqual(plain(asked), [[3, 1]]);
	// The same three files, rewritten (no new note), the quoted one first.
	assert.equal(notes(h).length, 3); assert(notes(h).every(file => before.has(file)));
	assert.match(order[0], /Carol|original/i); assert.equal(order.length, 3);
	for (const file of notes(h)) assert.match(file.content, /v2/, file.path);
	assert(!main.content.includes('MY EDIT'));
	assert.deepEqual(plain(h.frontmatter(main.content).tags), ['mine']);
	assert(main.content.includes('![[Saved/X/quoted/'), 'still embeds the quoted note');
	assert.equal(h.notices.at(-1), 'Updated 3 of 3 saved posts.');
	// The last typed tags are left alone.
	assert.deepEqual(plain(plugin.settings.lastManualTags), ['other']);
});

test('Update saved posts: confirmation, missing posts, nothing to update', async () => {
	let { h, plugin, state } = await saved();
	// Canceled: nothing is fetched.
	plugin.answer = false; let requests = 0;
	const request = h.mock.requestUrl; h.mock.requestUrl = options => { requests++; return request(options); };
	state.version = 'v2';
	await plugin.updateSavedPosts();
	assert.equal(requests, 0); assert(notes(h).every(file => !file.content.includes('v2')));
	// A post that is gone leaves its note unchanged; the others are updated.
	plugin.answer = true; state.gone = ['43'];
	const bob = notes(h).find(f => f.content.includes('Also this')), old = bob.content;
	await plugin.updateSavedPosts();
	assert.equal(h.notices.at(-1), 'Updated 2 of 3 saved posts. 1 left unchanged:');
	const summary = h.noticeObjects.at(-1), all = el => [el, ...el.children.flatMap(all)];
	const reasons = all(summary.messageEl).filter(el => el.tag === 'li').map(el => el.text);
	assert.equal(reasons.length, 1); assert.match(reasons[0], /^Post not found on X \(deleted, private or wrong link\): “Also this[^”]*”$/);
	// The note says so in its errors property, and is otherwise unchanged.
	const errors = h.frontmatter(bob.content).errors;
	assert.equal(errors.length, 1); assert.match(errors[0], /^Update on \d{4}-\d{2}-\d{2} failed: post not found on X \(deleted, private or wrong link\)$/);
	assert.equal(h.frontmatter(bob.content).post_unavailable, true, 'the post is gone from X');
	assert.equal(bob.content.slice(bob.content.indexOf('\n---\n')), old.slice(old.indexOf('\n---\n')));
	// Retry: the failed note again, without the dialog; once it is back, it is updated.
	const retry = all(summary.messageEl).find(el => el.tag === 'button');
	assert.equal(retry.text, 'Retry 1 note');
	state.gone = []; retry.events.click({ stopPropagation() {} });
	for (let i = 0; i < 50 && !h.notices.at(-1).startsWith('Updated 1 of 1'); i++) await tick();
	assert.equal(h.notices.at(-1), 'Updated 1 of 1 saved post.'); assert.notEqual(bob.content, old); assert(summary.hidden);
	assert.equal('errors' in h.frontmatter(bob.content), false, 'a successful update clears the error');
	assert.equal('post_unavailable' in h.frontmatter(bob.content), false, 'and the post is available again');
	// No saved posts.
	h = harness(); plugin = new h.Plugin();
	await plugin.updateSavedPosts();
	assert.equal(h.notices.at(-1), 'No saved posts found in “Saved/X”.');
});

test('Update saved posts runs behind a progress dialog that can stop after the current note', async () => {
	const { h, plugin, state } = await saved();
	state.version = 'v2';
	// Opened dialogs, to find the progress dialog and its Stop button.
	const opened = []; const open = h.ClipProgressModal.prototype.onOpen;
	h.ClipProgressModal.prototype.onOpen = function () { opened.push(this); return open.call(this); };
	const find = (el, text) => el.text === text ? el : el.children.map(child => find(child, text)).find(Boolean);
	let stopAfter = 1, stop;
	const modify = h.vault.modify; h.vault.modify = async (file, content) => {
		await modify(file, content);
		if (!--stopAfter) { stop = find(opened[0].contentEl, 'Stop'); stop.events.click(); }
	};
	await plugin.updateSavedPosts();
	assert.equal(opened.length, 1);
	assert.equal(stop.text, 'Stopping after this note...'); assert.equal(stop.disabled, true);
	assert(notes(h).some(file => file.content.includes('The original v2\n')) && !notes(h).some(file => /(My take|Also this) v2/.test(file.content)));
	assert.equal(h.notices.at(-1), 'Updated 1 of 3 saved posts. Stopped: 2 not updated.');
	// Running twice at once is refused.
	let release; const gate = new Promise(resolve => { release = resolve; });
	h.vault.modify = async (file, content) => { await gate; return modify(file, content); };
	const first = plugin.updateSavedPosts(); await tick();
	await plugin.updateSavedPosts();
	assert.equal(h.notices.at(-1), 'The saved posts are already being updated.');
	release(); await first;
	assert.equal(h.notices.at(-1), 'Updated 3 of 3 saved posts.');
});

test('saved notes: found by post_url or file name, threads recognized', async () => {
	const h = harness(), plugin = new h.Plugin();
	h.files.set('Saved/X', new h.TFolder('Saved/X')); h.files.get('Saved/X').parent = h.files.get('/');
	const add = (path, content) => h.insert(new h.TFile(path, content));
	add('Saved/X/a.md', '---\npost_url: https://x.com/alice/status/1\nthread_count: 3\n---\nText');
	add('Saved/X/Some post (2).md', 'No properties');
	add('Saved/X/c.md', '---\npost_url: https://x.com/carol/status/3\n---\n<div class="x-clipper-thread-separator">·</div>');
	add('Saved/X/notes.md', 'A note of my own');
	add('Saved/X/d.md', '---\npost_url: https://x.com/dave/status/4\nauthor_handle: "@Dave_X"\n---\nText');
	assert.deepEqual(plain((await plugin.withThreads(await plugin.savedNotes('Saved/X', false))).map(n => [n.file.name, n.url, n.thread, n.facts.author])), [
		['a.md', 'https://x.com/alice/status/1', true, 'alice'], ['c.md', 'https://x.com/carol/status/3', true, 'carol'], ['d.md', 'https://x.com/dave/status/4', false, '@Dave_X'], ['Some post (2).md', 'https://x.com/i/status/2', false, null],
	]);
});

test('update filters: conditions on dates, tags, authors, properties and quoted notes, all combined', () => {
	const h = harness();
	const day = d => Date.UTC(2026, 0, d);
	const note = (extra = {}) => ({ quoted: false, saved: day(10), posted: day(5), tags: ['art/painting', 'Tools'], author: 'alice', properties: { author_handle: 'alice', topics: ['design', 'web'], views: 1200 }, ...extra });
	const match = (conditions, facts = note()) => h.matchesAll(facts, conditions);
	assert.equal(match([]), true);
	// Dates: inclusive bounds on the chosen date; a note without it is left out; no bound: no limit.
	assert.equal(match([{ kind: 'date', field: 'saved', until: day(10) }]), true); assert.equal(match([{ kind: 'date', field: 'saved', until: day(9) }]), false);
	assert.equal(match([{ kind: 'date', field: 'saved', from: day(11) }]), false);
	assert.equal(match([{ kind: 'date', field: 'posted', until: day(6) }]), true);
	assert.equal(match([{ kind: 'date', field: 'posted', until: day(6) }], note({ posted: undefined })), false);
	assert.equal(match([{ kind: 'date', field: 'posted' }], note({ posted: undefined })), true, 'a date line without bounds does not limit');
	// Tags: any of them, case-insensitive, nested tags included, "#" optional.
	assert.equal(match([{ kind: 'tags', tags: ['#art'] }]), true); assert.equal(match([{ kind: 'tags', tags: ['ar'] }]), false);
	assert.equal(match([{ kind: 'tags', tags: ['other', '#ART/painting'] }]), true); assert.equal(match([{ kind: 'tags', tags: [] }]), true);
	// Authors: any of them, "@" optional, case-insensitive; a note without an author does not match.
	assert.equal(match([{ kind: 'author', authors: ['@Alice'] }]), true); assert.equal(match([{ kind: 'author', authors: ['bob', 'ALICE'] }], note({ author: '@alice' })), true);
	assert.equal(match([{ kind: 'author', authors: ['bob'] }]), false); assert.equal(match([{ kind: 'author', authors: ['alice'] }], note({ author: undefined })), false);
	// Property: present, or containing the value (lists and numbers too), names case-insensitive.
	assert.equal(match([{ kind: 'property', name: 'Author_Handle', value: '' }]), true); assert.equal(match([{ kind: 'property', name: 'missing', value: '' }]), false);
	assert.equal(match([{ kind: 'property', name: 'author_handle', value: 'ALI' }]), true); assert.equal(match([{ kind: 'property', name: 'topics', value: 'web' }]), true);
	assert.equal(match([{ kind: 'property', name: 'views', value: '120' }]), true); assert.equal(match([{ kind: 'property', name: '', value: 'x' }]), true);
	// Quoted posts' notes: left out, or only them.
	assert.equal(match([{ kind: 'quoted', only: false }], note({ quoted: true })), false); assert.equal(match([{ kind: 'quoted', only: true }], note({ quoted: true })), true);
	// Every condition must match (two tag lines: both).
	assert.equal(match([{ kind: 'tags', tags: ['art'] }, { kind: 'tags', tags: ['tools'] }]), true);
	assert.equal(match([{ kind: 'tags', tags: ['art'] }, { kind: 'author', authors: ['bob'] }]), false);
	// Suggestions: property names and a property's values, most frequent first, list items one by one.
	const facts = [note(), note({ properties: { author_handle: 'bob', topics: ['web', 'ai'], Views: 3 } }), note({ properties: { author_handle: 'alice' } })];
	assert.deepEqual(plain(h.propertyNames(facts)), ['author_handle', 'topics', 'views', 'Views']);
	assert.deepEqual(plain(h.propertyValues(facts, 'Author_Handle')), ['alice', 'bob']);
	assert.deepEqual(plain(h.propertyValues(facts, 'topics')), ['web', 'ai', 'design']);
	assert.deepEqual(plain(h.propertyValues(facts, 'views')), ['1200', '3']);
	assert.deepEqual(plain(h.propertyValues(facts, ' ')), []);
	const field = { value: '' }, picked = [];
	const suggest = new h.ValueSuggest(h.app, field, () => h.propertyNames(facts), value => picked.push(value));
	assert.deepEqual(plain(suggest.getSuggestions('VI')), ['views', 'Views']); assert.deepEqual(plain(suggest.getSuggestions('o')), ['author_handle', 'topics']);
	suggest.selectSuggestion('topics'); assert.deepEqual([field.value, picked], ['topics', ['topics']]);
	assert.equal(h.propertyTime('2026-01-02T09:30:00') > 0, true); assert.equal(h.propertyTime(''), undefined); assert.equal(h.propertyTime(null), undefined);
});

test('the update dialog: caution, filters added line by line, media, then the matching notes and buttons', async () => {
	const h = harness();
	const facts = (quoted, tags, saved, author) => ({ quoted, tags, saved, author, properties: { author_handle: author } });
	const notes = [{ name: 'q', label: 'Quoted original', facts: facts(true, [], Date.UTC(2026, 0, 1), 'carol') }, { name: 'a', label: 'Art post', facts: facts(false, ['art'], Date.UTC(2026, 0, 2), 'alice') }, { name: 'b', label: 'Tools post', facts: facts(false, ['tools'], Date.UTC(2026, 0, 3), 'Bob') }];
	let result = 'pending';
	const open = (downloads, list = notes) => { h.widgets.length = 0; h.menus.length = 0; return new h.UpdateSavedPostsModal(h.app, list, downloads, value => { result = value; }); };
	const modal = open({ images: true, videos: true, covers: true });
	const find = (cls, el = modal.contentEl) => el.querySelectorAll(`.${cls}`);
	const all = el => [el, ...el.children.flatMap(all)];
	const sections = find('x-clipper-section');
	const summary = i => find('x-clipper-section-summary')[i].text;
	const titles = () => sections.map(section => find('x-clipper-section-title', section)[0].text);
	const buttons = h.widgets.filter(w => w.kind === 'button');
	const submit = buttons[1];
	submit.text = undefined; Object.defineProperty(submit, 'text', { get() { return this.label; } });
	submit.events = { click: () => submit.click() };
	const listed = () => find('x-clipper-update-name').map(el => el.text);
	const quotedGroup = () => find('x-clipper-update-quoted')[0];
	// Caution (closed, with what is kept and lost), Filters, Media (closed), Matching notes last, then the buttons.
	assert.deepEqual(titles(), ['Caution', 'Filters', 'Media', 'Matching notes']);
	assert.deepEqual(sections.map(s => s.open), [false, true, false, true]);
	assert(sections.every(s => find('x-clipper-section-chevron', s.children[0])[0].icon === 'chevron-right' && s.children[0].classes.has('setting-item')));
	assert.equal(summary(0), 'Slow, many requests');
	assert(all(sections[0]).some(el => /Kept: the note's tags and the links to it\. Lost: your own edits/.test(el.text)));
	assert.equal(find('x-clipper-filter-add', sections[1].children[0]).length, 1, 'Add a filter is in the Filters header, without a count'); assert.equal(summary(1), ''); assert.equal(summary(3), '3 notes / 3');
	// Quoted posts' notes come last, in a closed group of their own.
	assert.deepEqual(listed(), ['Art post', 'Tools post', 'Quoted original']);
	assert.equal(quotedGroup().open, false);
	assert.deepEqual(all(quotedGroup()).filter(el => el.classes?.has('x-clipper-update-name')).map(el => el.text), ['Quoted original']);
	assert.equal(find('x-clipper-section-summary', quotedGroup())[0].text, '1 note');
	assert.match(find('x-clipper-update-details')[2].text, /^@carol · saved .*2026$/);
	quotedGroup().open = true; quotedGroup().events.toggle();
	// Native buttons; the primary one is not destructive.
	assert.equal(modal.contentEl.children.at(-1).classes.has('x-clipper-section'), false, 'the buttons come last, in a setting row');
	assert.deepEqual(buttons.map(b => b.label), ['Cancel', 'Update 3 notes']); assert.equal(submit.warning, undefined);
	// Media toggles have no descriptions.
	assert.deepEqual(h.widgets.filter(w => w.kind === 'toggle').map(w => w.setting), ['Download images again', 'Download videos again', 'Download covers again']);
	// Add a filter: a menu of filters; each adds a line.
	const click = () => { let stopped = 0; find('x-clipper-filter-add')[0].events.click({ preventDefault() { stopped++; }, stopPropagation() { stopped++; } }); assert.equal(stopped, 2, 'the header does not fold'); };
	const add = title => { click(); const menu = h.menus.at(-1); assert(menu.shown); menu.items.find(i => i.title === title).click(); return find('x-clipper-filter').at(-1); };
	click();
	assert.deepEqual(h.menus.at(-1).items.map(i => i.title), ['Saved date', 'Posted date', 'Tags', 'Author', 'Property', 'Quoted posts\' notes']);
	const inputs = line => all(line).filter(el => el.tag === 'input');
	const type = (el, value) => { el.value = value; el.events.input(); };
	const date = add('Saved date');
	assert.equal(find('x-clipper-filter-name', date)[0].text, 'Saved date');
	assert.deepEqual(inputs(date).map(el => el.type), ['datetime-local', 'datetime-local']);
	type(inputs(date)[1], '2026-01-02T12:00');
	assert.equal(summary(3), '2 notes / 3'); assert.equal(submit.text, 'Update 2 notes');
	const tags = add('Tags'); type(inputs(tags)[0], '#art');
	assert.deepEqual(['autocapitalize', 'autocorrect', 'spellcheck'].map(name => inputs(tags)[0].attributes[name]), ['off', 'off', 'false'], 'typed as is');
	assert.deepEqual(listed(), ['Art post']); assert.equal(summary(3), '1 note / 3');
	type(inputs(tags)[0], '#nothing');
	assert.equal(submit.text, 'No notes match'); assert.equal(submit.disabled, true); assert.equal(summary(3), '0 notes / 3');
	assert.equal(find('x-clipper-update-empty')[0].text, 'No saved post matches these filters.');
	submit.events.click(); assert.equal(result, 'pending', 'nothing to update keeps the dialog open');
	// Removing a line removes its filter.
	find('x-clipper-filter-remove', tags)[0].events.click();
	assert.equal(find('x-clipper-filter').length, 1); assert.equal(summary(3), '2 notes / 3');
	const author = add('Author'); type(inputs(author)[0], '@alice, carol'); assert.equal(summary(3), '2 notes / 3');
	type(inputs(author)[0], '@ALICE'); assert.deepEqual(listed(), ['Art post']);
	find('x-clipper-filter-remove', author)[0].events.click();
	// Property: the value field shows once a name is typed.
	const property = add('Property');
	assert.equal(inputs(property)[1].hidden, true);
	type(inputs(property)[0], 'author_handle'); assert.equal(inputs(property)[1].hidden, false);
	type(inputs(property)[1], 'carol'); assert.deepEqual(listed(), ['Quoted original']);
	find('x-clipper-filter-remove', property)[0].events.click();
	// Quoted posts' notes: left out, or only them; offered once.
	const quoted = add('Quoted posts\' notes'); assert.deepEqual(listed(), ['Art post']);
	const select = all(quoted).find(el => el.tag === 'select'); select.value = 'only'; select.events.change(); assert.deepEqual(listed(), ['Quoted original']);
	click(); assert(!h.menus.at(-1).items.some(i => i.title === 'Quoted posts\' notes'));
	assert.equal(quotedGroup().open, true, 'the group stays open while filtering');
	select.value = 'out'; select.events.change();
	assert.equal(quotedGroup(), undefined);
	// Media: off keeps the existing files.
	await h.widgets.find(w => w.setting === 'Download videos again').input(false);
	assert.equal(summary(2), 'Keeps the existing videos');
	submit.events.click();
	assert.deepEqual(result.notes.map(note => note.name), ['a']);
	assert.deepEqual(plain(result.media), { images: true, videos: false, covers: true });
	// Only the toggles the settings download; none: no Media section. No quoted notes: no quoted filter.
	open({ images: true, videos: false, covers: true });
	assert.deepEqual(h.widgets.filter(w => w.kind === 'toggle').map(w => w.setting), ['Download images again', 'Download covers again']);
	const bare = open({ images: false, videos: false, covers: false }, notes.slice(1));
	assert.deepEqual(bare.contentEl.querySelectorAll('.x-clipper-section-title').map(el => el.text), ['Caution', 'Filters', 'Matching notes']);
	bare.contentEl.querySelectorAll('.x-clipper-filter-add')[0].events.click({ preventDefault() {}, stopPropagation() {} });
	assert(!h.menus.at(-1).items.some(i => i.title === 'Quoted posts\' notes'));
	// Long lists show the first 100.
	const many = Array.from({ length: 130 }, (_, i) => ({ label: `Post ${i}`, facts: facts(false, [], undefined, 'alice') }));
	const big = open({ images: false, videos: false, covers: false }, many);
	assert.equal(big.contentEl.querySelectorAll('.x-clipper-update-name').length, 100);
	assert.equal(big.contentEl.querySelectorAll('.x-clipper-update-empty')[0].text, 'and 30 more');
	// Cancel resolves with null.
	h.widgets.filter(w => w.kind === 'button')[0].click();
	assert.equal(result, null);
	// The authors of saved posts are suggested in the Author field.
	const input = { value: '@b', selectionStart: 2, setSelectionRange(start) { this.selectionStart = start; } };
	const suggest = new h.WordSuggest(h.app, input, () => ['carol', 'Bob', 'alice'], '@', /^[@＠]/, () => {});
	assert.deepEqual(plain(suggest.getSuggestions()), ['Bob']);
	suggest.selectSuggestion('Bob'); assert.equal(input.value, '@Bob ');
});

test('the update dialog: a shortcut adds a filter on the errors property, when some notes have errors', () => {
	const h = harness();
	const facts = properties => ({ quoted: false, tags: [], saved: Date.UTC(2026, 0, 1), author: 'alice', properties });
	const notes = [{ label: 'Fine', facts: facts({ author_handle: 'alice' }) }, { label: 'Broken', facts: facts({ author_handle: 'alice', errors: ['Image 1: Request failed, status 403'] }) }];
	const open = list => { h.menus.length = 0; return new h.UpdateSavedPostsModal(h.app, list, { images: true, videos: true, covers: true }, () => {}); };
	const all = el => [el, ...el.children.flatMap(all)];
	const menuOf = modal => { modal.contentEl.querySelectorAll('.x-clipper-filter-add')[0].events.click({ preventDefault() {}, stopPropagation() {} }); return h.menus.at(-1).items.map(i => i.title); };
	assert(!menuOf(open([notes[0]])).includes('Posts with errors'), 'no notes with errors: not offered');
	const modal = open(notes);
	assert.equal(menuOf(modal)[0], 'Posts with errors');
	h.menus.at(-1).items[0].click();
	const line = modal.contentEl.querySelectorAll('.x-clipper-filter').at(-1);
	const inputs = all(line).filter(el => el.tag === 'input');
	assert.deepEqual([inputs[0].value, inputs[1].hidden], ['errors', false], 'a property filter on errors, value field shown');
	assert.deepEqual(modal.contentEl.querySelectorAll('.x-clipper-update-name').map(el => el.text), ['Broken']);
	assert(!menuOf(modal).includes('Posts with errors'), 'offered once');
});

test('the update dialog: a shortcut adds a filter on the pending property, when some notes are pending', () => {
	const h = harness();
	const facts = properties => ({ quoted: false, tags: [], saved: Date.UTC(2026, 0, 1), author: 'alice', properties });
	const notes = [{ label: 'Done', facts: facts({}) }, { label: 'Waiting', facts: facts({ pending: true }) }];
	const open = list => { h.menus.length = 0; return new h.UpdateSavedPostsModal(h.app, list, { images: true, videos: true, covers: true }, () => {}); };
	const menuOf = modal => { modal.contentEl.querySelectorAll('.x-clipper-filter-add')[0].events.click({ preventDefault() {}, stopPropagation() {} }); return h.menus.at(-1).items.map(i => i.title); };
	assert(!menuOf(open([notes[0]])).includes('Pending posts'));
	const modal = open(notes);
	assert.equal(menuOf(modal)[0], 'Pending posts');
	h.menus.at(-1).items[0].click();
	assert.deepEqual(modal.contentEl.querySelectorAll('.x-clipper-update-name').map(el => el.text), ['Waiting']);
	assert(!menuOf(modal).includes('Pending posts'), 'offered once');
});

test('Update saved posts updates only the notes the filters chose', async () => {
	const { h, plugin, state } = await saved();
	state.version = 'v2';
	plugin.choose = note => note.facts.tags.includes('other');
	await plugin.updateSavedPosts();
	assert(notes(h).some(file => file.content.includes('Also this v2')));
	assert(!notes(h).some(file => /(My take|The original) v2\n/.test(file.content)));
	assert.equal(h.notices.at(-1), 'Updated 1 of 1 saved post.');
	// Choosing nothing (canceling the dialog) does nothing.
	plugin.choose = () => false; const before = h.notices.length;
	await plugin.updateSavedPosts();
	assert.equal(h.notices.length, before);
});

test('Update saved posts can keep the existing media files instead of downloading them again', async () => {
	const { h, plugin, state } = await saved();
	const main = notes(h).find(f => f.content.includes('My take'));
	const image = 'Saved/X/attachments/post_42_image_1.jpg';
	assert(main.content.includes(`![[${image}]]`)); assert.equal(h.frontmatter(main.content).cover, `[[${image}]]`);
	state.version = 'v2';
	const downloads = []; const request = h.mock.requestUrl;
	h.mock.requestUrl = options => { if (!/api\.(fx|vx)twitter/.test(options.url)) downloads.push(options.url); return request(options); };
	plugin.media = { images: false, videos: true, covers: false };
	await plugin.updateSavedPosts();
	assert.deepEqual(downloads, []);
	assert(main.content.includes('My take v2')); assert(main.content.includes(`![[${image}]]`));
	assert.equal(h.frontmatter(main.content).cover, `[[${image}]]`);
	assert(h.files.has(image));
	// Downloading again (the default) requests the images.
	plugin.media = undefined;
	await plugin.updateSavedPosts();
	assert(downloads.some(url => url.includes('pbs.twimg.com/media/a')), downloads.join());
	// existingFile finds a note's file by name, with or without a number.
	const files = new Set(['A/post_1_image_1.jpg', 'A/post_1_image_10_1.png', 'A/post_1_video_1_thumb.jpg']);
	assert.equal(h.existingFile('A/post_1_image_1', files), 'A/post_1_image_1.jpg');
	assert.equal(h.existingFile('A/post_1_image_10', files), 'A/post_1_image_10_1.png');
	assert.equal(h.existingFile('A/post_1_video_1', files), undefined);
	assert.equal(h.existingFile('A/post_1_video_1_thumb', files), 'A/post_1_video_1_thumb.jpg');
});

test('the update dialog leaves posts gone from X out by default, with a filter that can be changed or removed', () => {
	const h = harness();
	const facts = properties => ({ quoted: false, tags: [], saved: Date.UTC(2026, 0, 1), author: 'alice', properties });
	const notes = [{ label: 'Fine', facts: facts({}) }, { label: 'Gone', facts: facts({ post_unavailable: true, errors: ['Update on 2026-12-06 failed: post not found on X'] }) }, { label: 'Text flag', facts: facts({ Post_Unavailable: 'true' }) }];
	h.menus.length = 0;
	const modal = new h.UpdateSavedPostsModal(h.app, notes, { images: true, videos: true, covers: true }, () => {});
	const listed = () => modal.contentEl.querySelectorAll('.x-clipper-update-name').map(el => el.text);
	const line = modal.contentEl.querySelectorAll('.x-clipper-filter')[0];
	assert.equal(line.querySelectorAll('.x-clipper-filter-name')[0].text, 'Unavailable posts');
	assert.deepEqual(listed(), ['Fine'], 'left out by default');
	const all = el => [el, ...el.children.flatMap(all)];
	const select = all(line).find(el => el.tag === 'select');
	assert.equal(select.value, 'out');
	select.value = 'only'; select.events.change(); assert.deepEqual(listed(), ['Gone', 'Text flag']);
	line.querySelectorAll('.x-clipper-filter-remove')[0].events.click(); assert.deepEqual(listed(), ['Fine', 'Gone', 'Text flag']);
	modal.contentEl.querySelectorAll('.x-clipper-filter-add')[0].events.click({ preventDefault() {}, stopPropagation() {} });
	assert(h.menus.at(-1).items.some(i => i.title === 'Unavailable posts'), 'can be added again');
	// No such notes: no filter, nothing offered.
	h.menus.length = 0;
	const plainModal = new h.UpdateSavedPostsModal(h.app, [notes[0]], { images: true, videos: true, covers: true }, () => {});
	assert.equal(plainModal.contentEl.querySelectorAll('.x-clipper-filter').length, 0);
	plainModal.contentEl.querySelectorAll('.x-clipper-filter-add')[0].events.click({ preventDefault() {}, stopPropagation() {} });
	assert(!h.menus.at(-1).items.some(i => i.title === 'Unavailable posts'));
	// Only the post itself being gone counts, not a post of its thread.
	assert.deepEqual(['Post API returned 404', 'API error 410', 'Post API returned 403', 'Thread post 2 of 3 not loaded: post not found on X', 'Could not fetch. Post API returned 404'].map(h.isPostNotFound), [true, true, false, false, false]);
});

test('Update saved posts fetches ahead in parallel, each post once, and still saves the notes one by one', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	const ids = ['51', '52', '53', '54', '55', '56', '57', '58'];
	let version = 'v1', inFlight = 0, most = 0;
	const fetched = [];
	h.setRequest(async ({ url }) => {
		const id = url.match(/status\/(\d+)/)?.[1];
		inFlight++; most = Math.max(most, inFlight);
		await new Promise(resolve => setTimeout(resolve, 5));
		inFlight--;
		if (version === 'v2') fetched.push(id);
		return { status: 200, json: { tweet: { id, url: `https://x.com/alice/status/${id}`, text: `Post ${id} ${version}`, author: { name: 'Alice', screen_name: 'alice' } } } };
	});
	for (const id of ids) await plugin.clipPost(`https://x.com/alice/status/${id}`, false, '');
	assert.equal(most, 1, 'a single clip fetches one post at a time');
	const writes = [];
	const modify = h.vault.modify; h.vault.modify = async (file, content) => { writes.push(content.match(/Post (\d+)/)[1]); return modify(file, content); };
	plugin.askToUpdateSavedPosts = async notes => ({ notes: [...notes].sort((a, b) => a.url.localeCompare(b.url)), media: { images: true, videos: true, covers: true } });
	version = 'v2';
	await plugin.updateSavedPosts();
	assert.equal(h.notices.at(-1), 'Updated 8 of 8 saved posts.');
	assert(most > 1 && most <= 3, `up to 3 posts fetched at once (${most})`);
	assert.deepEqual([...fetched].sort(), ids, 'each post fetched once');
	assert.deepEqual(writes, ids, 'notes saved one by one, in order');
	assert(notes(h).every(file => file.content.includes(' v2')));
});

test('updating a post also updates its quoted post\'s note (text and excluded media), from Update saved posts and from the clip dialog', async () => {
	const { h, plugin, state } = await saved();
	const quoted = notes(h).find(f => f.path.includes('/quoted/'));
	const image = h.vault.getAbstractFileByPath('Saved/X/quoted/attachments/post_40_image_1.jpg');
	assert(image && quoted.content.includes(image.path));
	// Removed before marks existed: the note only has excluded_media.
	quoted.content = quoted.content.replace(`![[${image.path}]]`, '');
	await h.app.fileManager.processFrontMatter(quoted, data => { data.excluded_media = ['post_40_image_1']; });
	state.version = 'v2';
	plugin.choose = n => n.file.content.includes('My take');
	await plugin.updateSavedPosts();
	assert.match(quoted.content, /The original v2/);
	assert(quoted.content.includes('*Image 1 (excluded from downloads)*'), quoted.content);
	assert.deepEqual(plain(h.frontmatter(quoted.content).excluded_media), ['post_40_image_1']);
	// The clip dialog, updating the saved post.
	state.version = 'v3';
	plugin.askToUpdateExisting = async () => true;
	await plugin.clipPost('https://x.com/alice/status/42', false, '');
	assert.match(quoted.content, /The original v3/);
	assert.match(notes(h).find(f => f.content.includes('My take')).content, /My take v3/);
	// A new clip quoting it leaves it alone.
	state.version = 'v4';
	plugin.askToUpdateExisting = async () => false;
	await plugin.clipPost('https://x.com/alice/status/42', false, '');
	assert.match(quoted.content, /The original v3/);
});

test('"Remove media from this post" also lists the media of the quoted post\'s note', async () => {
	const { h, plugin } = await saved();
	const main = notes(h).find(f => f.content.includes('My take'));
	const opened = [];
	const open = h.mock.Modal.prototype.open;
	h.mock.Modal.prototype.open = function () { opened.push(this); return open.call(this); };
	try { await plugin.chooseMediaToRemove(main); } finally { h.mock.Modal.prototype.open = open; }
	const labels = opened[0].media.map(item => item.label);
	assert.deepEqual(plain(labels), ['Image 1', 'Quoted post, image 1']);
	await opened[0].media[1].remove();
	const quoted = notes(h).find(f => f.path.includes('/quoted/'));
	assert(quoted.content.includes('*Image 1 (excluded from downloads)*'));
	assert.deepEqual(plain(h.frontmatter(quoted.content).excluded_media), ['post_40_image_1']);
	assert(!('excluded_media' in h.frontmatter(main.content)));
});

test('a saved post is found by its link before anything is fetched, alone or in a batch', async () => {
	const { h, plugin } = await saved();
	const fetched = []; const request = h.request;
	h.setRequest(async options => { fetched.push(options.url); return request(options); });
	let asked = 0;
	plugin.askToUpdateExisting = async () => { asked++; assert.deepEqual(fetched, [], 'asked before any request'); return false; };
	await plugin.clipPost('x.com/alice/status/42', false, '');
	assert.equal(asked, 1); assert.deepEqual(fetched, []);
	assert.equal(h.notices.at(-1), 'This post is already saved. The existing note was kept unchanged.');
	// A batch: one answer for the saved posts, then only the new one is fetched.
	await plugin.clipPosts(['https://x.com/alice/status/42', 'www.x.com/bob/status/43', 'twitter.com/dave/status/44'], false, '');
	assert.equal(asked, 2);
	assert(fetched.length && fetched.every(url => url.includes('/44')), fetched.join('\n'));
	assert.match(h.notices.find(n => /already saved, skipped/.test(n)), /2 already saved, skipped/);
});

test('lookups of saved notes during a clip or update: one scan, then an index that lookups made at the same time share', async () => {
	const { h, plugin } = await saved();
	let listings = 0; const list = h.vault.getMarkdownFiles; h.vault.getMarkdownFiles = () => { listings++; return list(); };
	const found = await plugin.withNoteIndex(async () => {
		const first = await plugin.findExisting('42', 'Saved/X');
		const rest = await Promise.all(['43', '42', '99', '43'].map(id => plugin.findExisting(id, 'Saved/X')));
		// A note the plugin creates meanwhile is found too.
		const created = await plugin.savePostAsNote('New post.md', 'Saved/X', '---\npost_url: https://x.com/dave/status/77\n---\nNew');
		return [first, ...rest, await plugin.findExisting('77', 'Saved/X'), created];
	});
	assert.deepEqual(found.map(file => file?.basename), ['My take v1', 'Also this v1', 'My take v1', undefined, 'Also this v1', 'New post', 'New post']);
	assert.equal(listings, 2, 'a scan, then one listing for the index');
	assert.equal(plugin.noteIndex, undefined, 'dropped once done');
	assert.equal((await plugin.findExisting('77', 'Saved/X'))?.basename, 'New post');
});
