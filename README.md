# X Clipper

Save X (Twitter) posts as Obsidian notes, with optional local images and videos.

[日本語](README.ja.md)

## Changes from the original project

This is a fork of [RyotaUnzai/x-clipper](https://github.com/RyotaUnzai/x-clipper), based on its commit [`c311a71`](https://github.com/RyotaUnzai/x-clipper/commit/c311a71) (version 1.2.0). To see every change, compare this branch with that commit. Changes so far, with their commits:

**English and dates**
- Saved and posted dates use a configurable [Moment.js format](https://momentjs.com/docs/#/displaying/format/) (default `YYYY-MM-DD HH:mm`) instead of a fixed Japanese format. (`b39c230`)
- `date_posted` / `date_saved` properties are stored as `YYYY-MM-DDTHH:mm:ss` local time, which Obsidian recognizes as Date & time properties. (`e835190`)

**Default note**
- The note body contains only the post, laid out like on X: profile picture, name and @handle, reply line, text, media, poll, quoted post and community note. No title heading or Author / Saved / Original lines. (`e835190`)
- Technical and filterable data moves to Properties: tags, handle, profile and post URLs, type, posted and saved dates, reply and quoted-post links, image and video counts. Date properties get Obsidian's Date & time type. (`e835190`, `ec5abdf`)

**Content and media**
- X Articles (long-form posts) are saved in full as Markdown, with their cover and inline media. (`a1b0642`, ported from [lucassynnott/x-clipper](https://github.com/lucassynnott/x-clipper))
- Articles: `x.com/<user>/article/…` links accepted, images placed inline, `type: article` property, full headline as note title, quoted articles show headline and preview. (`5d57ca4`)
- Images download at original resolution; videos at the highest-bitrate MP4. (`5872cdd`, `b29e3be`)
- Quoted posts keep their images and videos; polls are saved with results. (`5872cdd`)
- Links and @mentions in the text stay clickable; URLs containing `_` are no longer broken. (`5872cdd`)
- Optional, approval-based expansion of leftover t.co short links. (`ffe7101`)
- New post data: posted time, likes, reposts, replies, quotes, bookmarks, views, language, reply and quote details, community note, author bio, followers and profile picture. (`3bca198`)

**Templates and editor**
- Note title template (the file name), default `[post_text:80]`, with `[name:N]` shortening and an ellipsis. (`b674e5a`)
- Editable line labels ("Post by…", "Author", "Saved", …) with live preview. (`2b86b81`)
- An **Available variables** list in the editor documents every variable; selecting one inserts it. (`9c0be27`)
- X-style author header (`[author_header]`) with a remote profile picture. (`b29e3be`)
- Quoted posts are shown as an X-style card with the quoted author's picture, name and @handle (`[quote_block]`). (`cc66198`)
- Quoted posts are saved as their own notes in `quoted/` (media in `quoted/attachments/`) and embedded in the clipped note. (`19c4b35`)
- Tags from the post's hashtags are now optional and off by default.
- Default posts folder is `X Posts` (was `X_Posts`). (`02eae0d`)
- Profile links use the permanent user ID instead of the handle. (`3d09a73`)
- Default properties are reordered: tags, type, author, post link, dates, media counts, then quoted post and reply links. (`c65aa0b`)
- Clip several posts at once: the link field takes one link per line. (`0cfac66`)
- A batch asks about remaining t.co links once for all its posts. (`b09d3d5`)
- The link field lines up with the rest of the dialog and grows to at most a fifth of the screen height. (`4965c3f`, `1a4f5bb`)
- A batch fetches every post before asking about t.co links, so the prompt shows the total; the link field grows with its content. (`8a772c0`)
- New `cover` property with the note's cover image (article cover, first image, or the quoted post's first image). (`fa74f00`)
- Clipping a post again asks whether to update the saved note or skip it; a batch asks once. (`074bbce`)
- Updating a saved post also renames its note to the current file name. (`1553378`)
- Clip whole threads in one note, with a dot between posts (dialog toggle and setting). (`759f56b`)
- Quoted posts in thread replies get their own notes; clearer "Post already saved" dialog (one description of what is kept and replaced); less space around thread dots. (`8dc2fcb`)
- The clip dialog's fields tell password managers and autofill to stay away. (`7298d1a`)
- `image_count` and `video_count` are left out when there are no images or videos. (`1ebe588`)
- No Clear all button under the tags in the clip dialog. (`e7aee31`)
- The link field sits right under its description in the clip dialog. (`a9a9392`)
- Whole threads are clipped by default. (`74f6c85`)
- A post with only a video gets the video's thumbnail as its `cover`. (`368b946`)
- A quoted video's thumbnail is the cover too when the post has no media of its own. (`59bf742`)
- X Articles start with their cover image and headline, as on X. (`df7b9b0`)
- Removed automatic settings migrations and upstream legacy handling: settings are only written when you change them. (`482fa59`) (`f54b3d6`)
- Clipping a post that was only quoted upgrades it: links move to the full clip and the quoted copy is removed. (`a9f9b94`)
- Fixed the template editor panes overlapping on phones. (`dc82c5e`)

**Other**
- Clip from other apps with `obsidian://x-clipper?url=…` (share sheets, Shortcuts). (`cb28026`, ported from [lucassynnott/x-clipper](https://github.com/lucassynnott/x-clipper))
- yo-l-an added as co-author in the manifest. (`e39d22b`)

![](./assets/post_page.png)

Paste a post URL using the ribbon's X icon or the **Clip post** command. Add space-separated tags, choose whether to open the note, then select **Clip post** (or press Ctrl/Cmd+Enter). A failed save keeps the dialog's input. Closing the dialog does not cancel an active save.

When a post is already saved, X Clipper asks whether to **Update** or **Skip** it. Updating rewrites the note with the post's current content and media: the note is renamed the way a new clip would be named (it stays in its folder, links to it are updated by Obsidian, and a name already taken gets a number) and keeps its tags (the tags you entered are added). Its downloaded files are overwritten in place, and files the post no longer has are moved to the trash unless another note uses them. Your own edits to the note are replaced. Skip, or closing the dialog, keeps the note unchanged. In a batch, one question covers every post that is already saved.

### Threads

Turn on **Clip whole thread** in the dialog to save the author's whole thread in one note, from any of its posts (the first, the last or one in between). The note is named and identified after the thread's first post. The author header appears once; each later post follows a small centered dot, with its text, images and videos, poll, quoted post and community note. Quoted posts in later posts get their own notes too, like the first post's; a post quoting another post of the same thread keeps it as a card. Replies by other people are not included. The `thread_count` property holds the number of posts, and `image_count`, `video_count` and `cover` take the whole thread into account. The toggle's default is the **Clip whole threads** setting. A post that is not part of a thread is saved as usual. If the thread cannot be listed, the post is saved on its own and a notice says so. The thread is listed with FxTwitter's thread API, then each post is fetched like a single clip. In a batch, two links of the same thread give one note.

To clip several posts at once, enter one link per line (spaces and commas also work); the paste button adds the clipboard on a new line. The button shows how many posts will be clipped, and repeated links are clipped once. All the posts are fetched first, then saved one after another with the same tags, and one notice sums up the result instead of one per post. With t.co expansion set to ask, one prompt covers the whole batch and shows the total number of links. Posts in the same batch that quote each other, or quote the same post, share one note. Links that could not be clipped stay in the dialog so you can try again. The field grows with its content. With **Open saved note**, the last note is opened; with **Copy note link**, the links of all the notes are copied, one per line.

### X Articles

X Articles (long-form posts) are saved in full: headings, lists, quotes, links, bold/italic, code blocks, LaTeX and embedded posts are converted to Markdown, and images and videos are placed where they appear in the article. As on X, the note starts with the cover image (`[article_cover]`) and the headline, followed by the author and the text. The note title is the full headline (**Note title for X Articles**, default `[article_title]`), and the `type` property is `article` (otherwise `post`).

You can clip an article with the link of the post that published it (`x.com/<user>/status/…`) or its article link with a post ID (`x.com/<user>/article/…`). Links of the form `x.com/i/article/…` use an internal ID that cannot be looked up; X Clipper explains this and asks for the post link instead. When a clipped post quotes an article, the quote shows the article's headline, preview text and cover image.

The plugin fetches public post data using FxTwitter, with vxTwitter as a fallback. It does not require your X credentials or an API key. These third-party services receive the requested post identifier. Private, deleted or unavailable posts may not be retrievable.

X shortens every link to t.co. FxTwitter and vxTwitter normally return the full URLs, but a few t.co links can remain, for example at the end of long posts when the vxTwitter fallback is used. When that happens, X Clipper asks whether to expand them. Expanding sends one request per link to t.co and reads the destination from its reply; the linked sites are not visited. Links that cannot be resolved stay as they are. Select **Remember my choice** to stop being asked, and change it later under **Expand remaining t.co links** in the settings.

### Quoted posts

When a clipped post quotes another post, X Clipper fetches the quoted post in full and saves it as its own note in `{Posts folder}/quoted/`, with its images and videos in `{Posts folder}/quoted/attachments/`. Quoted posts stay apart from the posts you clipped yourself. The clipped note embeds the quoted note (`![[…]]`) where the quote appears, styled as a card. The quoted note uses the same templates, without your manual tags. If that post quotes yet another post, the deeper quote stays inside its note as a card.

If the quoted post already has a note, it is linked without a notice: the clipped note in the posts folder if there is one, otherwise its note in `quoted/`.

A clipped note is always preferred over a quoted copy. When you clip a post that was only saved as a quoted post, X Clipper tells you it is upgrading it: the full clip is saved in the posts folder, every link and embed pointing to the quoted copy is changed to point to the clip, links to the quoted copy's images (such as `cover` properties) move to the clip's copy of the same image, and the quoted copy and its attachments (unless still used elsewhere) are moved to the trash. The same clean-up happens when a post exists both as a clip and as a quoted copy (from older versions), the next time it is clipped or quoted. If the quoted post cannot be fetched or saved, the quote is kept inside the clipped note as a card, as when **Save quoted posts as notes** is off. With t.co expansion set to ask, one prompt covers both posts.

Saving the same post again keeps the existing note, including your edits, and does not download its media again. Posts are recognized by their `post_url` property, or by the post ID in the file name when a template has no `post_url`. Existing notes and attachments are never bulk-renamed or migrated, and settings are never changed automatically: new options use their default until you change them.

### Clip from other apps

Open `obsidian://x-clipper?url=<encoded post URL>` to save a post without the dialog, for example from an Android share-sheet automation (Tasker, MacroDroid, HTTP Shortcuts) or an iOS Shortcut. Optional parameters:

| Parameter | Meaning |
|---|---|
| `url` | The post URL (URL-encoded). |
| `text` | Shared text containing a post URL; used when `url` is missing or invalid. |
| `tags` | Space- or comma-separated tags, e.g. `tags=reading%20tools`. |
| `open` | `true` or `false` to override **Open saved note after saving**. |
| `thread` | `true` or `false` to override **Clip whole threads**. |

Example: `obsidian://x-clipper?url=https%3A%2F%2Fx.com%2Fuser%2Fstatus%2F123&tags=inbox`

## Installation

Install X Clipper from Community plugins, or copy main.js, manifest.json and styles.css from a release into `.obsidian/plugins/x-clipper/` and enable it. After replacing a running plugin, disable and re-enable it or restart Obsidian.

## Settings

After the folder and after-save options, settings are grouped under **Media**, **Tags**, **Quotes and links** and **Templates**, in the order below.

| Setting | Default | Behavior |
|---|---|---|
| Posts folder | X Posts | Vault-relative folder; empty means the vault root. Saved when the field loses focus. |
| Copy note link to clipboard | On | Copies a link including the vault-relative path. Failure does not fail the saved note. |
| Open saved note after saving | Off | Also configurable for each clip. |
| Clip whole threads | On | Default for the dialog's **Clip whole thread** toggle: save the author's whole thread in one note. |
| Download images | On | Saves images under `{Posts folder}/attachments/`. |
| Download videos | On | Independently controls videos. |
| Media when downloading is disabled | Keep URL links | Choose links, omit, or remote images / video links. |
| Tags from hashtags | Off | Add the post's hashtags to the note's `tags`. When off, hashtags stay in the text only; tags typed when clipping are always added. |
| Save quoted posts as notes | On | Save a quoted post as its own note in `{Posts folder}/quoted/` and embed it. When off, the quote is a card inside the note. |
| Saved date format | YYYY-MM-DD HH:mm | [Moment.js format](https://momentjs.com/docs/#/displaying/format/) for `[saved_display]` and the Saved line, e.g. `MMMM D, YYYY h:mm A`. Month and weekday names follow Obsidian's display language. |
| Expand remaining t.co links | Ask each time | Links are already saved as full URLs. When a few stay shortened as t.co links (for example at the end of long posts fetched from the backup source), ask each time, always look up their full URLs, or keep them. |
| Note template | Default | Open the dedicated two-pane editor to customize new notes with live preview. |

Disabling downloads prevents media requests, attachment writes and attachment-directory creation for that media type. The post-data API is still requested. Remote images load when the note is viewed and can use network traffic, memory and application caches. Videos in remote mode remain ordinary links. Remote URLs may stop working; they are not an offline archive. Linked media is requested only when followed. Existing downloaded files are not deleted when the setting changes. If your plugin settings sync between devices, these settings can apply to those devices too.

Downloaded media is fetched sequentially at the best available quality: images at original resolution and videos at the highest-bitrate MP4. Only HTTPS media on twimg.com hosts is accepted, and content types are validated. Failed media does not stop text-note saving; safe source URLs are retained as links labeled download failed. Only successfully saved files get local embeds. If note creation fails, newly created attachments are cleaned up where safe; existing files are not removed.

## Templates

The default note contains only the post, laid out like on X: **article cover and headline (X Articles) → profile picture, name and @handle → Replying to → text → images / videos → poll → quoted post (embedded from its own note) → community note**. There is no title heading (the file name is the title) and no Author / Saved / Original link lines. Empty sections are omitted. Everything technical is stored as Properties (frontmatter) so you can sort, filter and search by it:

| Property | Content |
|---|---|
| tags | Tags as a list |
| type | `article` for X Articles, otherwise `post` |
| author_handle, author_url | Handle and profile link. The link uses the permanent user ID (`x.com/i/user/…`), so it keeps working after a handle change; without an ID (vxTwitter fallback) it uses the handle. |
| post_url | Link to the post (also used to recognize already-saved posts) |
| date_posted, date_saved | Date & time properties (local time) |
| image_count, video_count | Number of images and videos (of the whole thread for a thread); left out when there are none |
| thread_count | Number of posts, for a thread |
| quoted_post_url | Link to the quoted post |
| reply_to | Link to the replied-to post |
| cover | Cover image: the X Article cover, else the post's first image, else its first video's thumbnail, else the quoted post's cover (its image or video thumbnail). A link to the downloaded file, or the image URL when images are not downloaded (none with **Omit**). A video's thumbnail, the post's or the quoted post's, is downloaded (as `…_thumb.jpg`, not shown in the note) only when it is the cover and images are downloaded. Use it as the image property of a Bases card view. |

Properties without a value are left out. X Clipper assigns the Date & time type to `date_posted` and `date_saved` (Obsidian keeps one type per property name for the whole vault, so a name first used with text values would otherwise stay Text). Engagement counts, language, community note and the other post data are still available as variables in the template editor. The title, Author, Posted, Saved and Original lines are still available as variables, and their labels can be changed, if you want them back in a custom template.

Properties remain YAML frontmatter at the start of the file, as required by Obsidian. Obsidian can still show its native Properties panel at the top; configure Properties in document in Obsidian if you want to hide it. The plugin does not change that global setting. The optional `[properties]` variable remains available for custom templates, but it is not included in the default. Existing saved notes are not rewritten.

Select **Open template editor** in the plugin settings, or use **X Clipper: Edit note template** from the command palette. On desktop it opens a separate Obsidian window, reusing an existing editor window if one is already open. Mobile, and desktop environments without popout support, use a large dialog. Narrow screens stack the panes vertically.

Edit the Markdown body and YAML on the left; the right updates automatically after a short pause. Switch between **Rendered note** and **Markdown source**. One sample note shows landscape and portrait placeholders shared by images and videos; there is no sample selector. Adjacent media placeholders appear side by side for comparison, reflecting the requested size and known aspect ratio. Raw HTML is displayed as text in the rendered preview; the source view shows exact generated Markdown. No preview note or attachment is written. Frontmatter can be inspected in the collapsible block above the rendered note.

Editing automatically creates a custom template. **Save template** applies valid changes and closes the editor after saving succeeds. Invalid drafts or save failures keep the editor open and retain the draft. The footer buttons are ordered Close, Reset draft to default, Save template. **Reset draft to default** changes only the draft, so select Save template to apply the reset. Closing the editor discards unsaved edits. Media settings and tag history are not changed. Saved invalid templates are preserved for correction and fall back to the default when clipping. Unmodified built-in templates from 1.1.0/1.1.1 are updated to bracket notation and the old Properties footer is removed; unrelated custom templates are preserved.

### Available variables

The default template uses only some of the variables. The editor's **Available variables** list shows all of them, grouped (Post, Author, Dates, Engagement, Replies/quotes/notes, Tags, Media, Ready-made lines), each with a short description. Select one to insert it at the cursor. With the YAML editor focused, it is added as a `name: "[name]"` property, unless that property already exists. Ready-made lines and media are Markdown only, so they always go into the body. The full reference is in the variable table below.

### Note title

The note's file name is its title in Obsidian. Set it with **Note title** at the top of the template editor; the preview shows the result as you type. The default, `[post_text:80]`, is the first 80 characters of the post followed by `…` when the post is longer. Links are left out of the text, and X Articles use their headline. An empty post falls back to the `[title]` variable ("Post by Author").

`[name:N]` works with any variable in the note title and `[title]` formats: it keeps the first N characters and adds `…` only when it cut something. Examples: `[author_name] - [post_text:30]`, `[posted_display] [author_screen_name]`, `[post_id]`.

X Clipper recognizes already-saved posts by their `post_url` property. If your YAML template has no `post_url: "[post_url]"` and the note title has no `[post_id]`, ` (post ID)` is added to the file name so duplicates are still detected. Two different posts with the same title get a number appended.

### Labels

The template editor's **Labels** section changes the text the plugin writes around your data, with live preview.

| Field | Default | Used for |
|---|---|---|
| Title | `Post by [author_name]` | `[title]` for regular posts |
| Article title | `[article_title]` | `[title]` for X Articles |
| Author label | Author | Prefix of `[author_line]` |
| Original post label / link text | Original Tweet / View on X | `[original_line]` |
| Saved label | Saved | Prefix of `[saved_line]` |
| Image / Video link label | Image / Video | Media shown as links, e.g. "Image 1" |
| Download failed note | download failed | Appended to links of media that failed to download |
| Posted / Replying to label | Posted / Replying to | `[posted_line]`, `[reply_line]` |
| Quoted post link | View post | Link after the quoted author's @handle in `[quote_block]` |
| Community note title | Community note | Callout title of `[community_note_block]` |
| Stats format | `[likes] likes · [reposts] reposts · [replies] replies · [views] views` | `[stats_line]`; a ` · ` segment is dropped when its number is unavailable |

Title formats accept data variables such as `[author_name]`, `[author_screen_name]`, `[post_id]`, `[saved_display]` and `[post_text]`; unknown brackets stay as typed. Leave a line label empty to drop its `**Label:**` prefix. **Reset draft to default** also resets these fields.

Markdown uses `[variable]` and `[if variable]...[/if]`. There are no nested conditions, else branches, loops, expressions or executable scripts. In Markdown, `\[title]` displays a literal `[title]`. Only listed bracket names are variables: unrelated labels, normal Markdown links and `[[wiki links]]` remain literal. Reference-link labels remain intact. Legacy `{{variable}}` and `{{#if variable}}...{{/if}}` are still supported, including in custom templates. Values are inserted once, so brackets or braces inside post data are not evaluated. Text values are escaped for Markdown, preserving line breaks. Invalid conditions and unknown legacy variables are errors. Optional empty values/lists are false in conditions; zero and false are retained in YAML.

For example, a compact custom body could be:

```markdown
# [title]

[tags_inline]

[media]

[post_text]

[original_line]
```

Keep YAML in the separate frontmatter editor, without `---` delimiters:

```yaml
author: "[author_name]"
post_url: "[post_url]"
date_posted: "[date_posted]"
likes: "[likes]"
tags: "[tags]"
category: research
reviewed: false
rating: 0
```

An entire placeholder preserves its type: `tags: "[tags]"` produces a YAML list, not a string. The template is parsed before data insertion, then serialized using Obsidian's YAML API. Quotes and line breaks in author names therefore cannot introduce YAML keys. For a string with a prefix/suffix, only scalar variables are allowed. An empty optional whole-value variable omits the property; a literal empty list stays an empty list. An empty YAML editor removes frontmatter. Removed default properties are not silently re-added.

Use plain property names and flat scalar values/lists. Quote literal dates. Nested objects, duplicate names, multiple YAML documents, anchors, aliases and explicit YAML tags are not supported. The tags property must contain valid Obsidian tags as a list. Frontmatter keys cannot contain template variables.

| Variables | Type / meaning |
|---|---|
| title, post_text | Generated title (the headline for X Articles) and post text (full Markdown for X Articles). In the body, links and @mentions in the text stay clickable. |
| post_id, post_url | Post ID as a string, canonical post URL. |
| author_name, author_screen_name, author_url | Author information. |
| tags, manual_tags, auto_tags | Lists without #; combined, typed, and extracted tags. |
| image_urls, video_urls | Original media URL lists (images at original resolution). Quoted-post media is not included. |
| image_paths, video_paths | Vault-relative paths of successful downloads only. |
| image_count, video_count | Original media counts, including skipped files (whole thread). |
| thread, thread_count | The thread's later posts, each after a centered dot (Markdown body only), and the number of posts in the thread (empty for a single post). |
| downloaded_media_count | Number of successfully saved media files. |
| date_saved, saved_display | Saving time as a Date & time property value (YYYY-MM-DDTHH:mm:ss, local time) and as display text in the configured date format. |
| date_posted, posted_display | Publishing time of the post, in the same two forms. |
| likes, reposts, replies, quotes, bookmarks, views | Engagement counts at clipping time, as numbers. Some are only available from FxTwitter. |
| lang | Language code reported by X, e.g. en. |
| reply_to, reply_to_url | Handle and URL of the post being replied to. |
| quote_url, quote_author_name, quote_author_screen_name, quote_author_avatar_url, quote_text | The quoted post, if any (the picture URL needs FxTwitter). |
| quote_note | Wiki link to the quoted post's own note, e.g. `quoted_note: "[quote_note]"`. |
| community_note | Community note text, if any. |
| author_avatar_url, author_description, author_followers | Author profile picture URL (400px), bio and follower count. |
| author_id | Numeric user ID, which does not change when the handle does. |
| tags_inline | Markdown tags with #. |
| media, images, videos | Media display respecting download results and skip settings. |
| article_cover | The X Article cover image. Templates without it show the cover in `[media]` instead. |
| image_links, video_links | Explicit safe URL links, even when skip mode is omit. |
| author_line, original_line, saved_line, posted_line, reply_line | Complete Markdown lines using the configured labels. |
| author_header, author_avatar | Profile picture, name and @handle laid out like on X (an `x-author` callout styled by the plugin), or just the picture. The picture is shown from X, not downloaded. |
| quote_block, community_note_block | Quoted post: an embed of its own note, or (when that note is off or unavailable, and in the editor preview) an X-style card (`[!x-quote]` callout: a View post link on top, the quoted author's picture, name and @handle as a nested `[!x-author]` callout, then its text, images and videos); community note as a `[!note]` callout. |
| poll_block | Poll options with their final or current percentages. |
| stats_line | Engagement counts using the Stats format. |
| properties | Static table of final frontmatter values. |

Data variables above are available in YAML. Markdown display variables are body-only. Use display variables instead of directly printing lists in Markdown. Templates never trigger downloads. If downloads are enabled while a custom template omits all media/path variables, disable downloads to avoid unused attachments; Save displays a reminder.

Tag suggestions reflect usage frequency, and the last manually selected tags are remembered, including an intentionally empty selection. Typed tags and suggestion buttons stay synchronized. Tags support Unicode, hyphens and nested paths such as art/rigging; numeric-only tags are invalid.

## Image and video display sizes

Set display sizes directly on a media placeholder in the Markdown body:

```markdown
[media landscape=640 portrait=x640]
```

Images and videos share the same sizing: landscape media uses a 640px width; portrait media uses a 640px height. The original mixed media order is preserved. Aspect ratio is preserved and narrow panes can reduce the rendered width. These are display sizes only: downloaded files are not resized or recompressed.

| Value | Meaning |
|---|---|
| `640` | Width of 640px, proportional height. |
| `x640` | Height of 640px, proportional width calculated from source dimensions. |
| `640x480` | Fit within a 640px by 480px box without stretching or cropping. |

`landscape`, `portrait`, `square` and `size` are supported. Square media uses `square`, then `landscape`, then `size` as fallbacks. If the API does not provide valid width and height, only `size` is used; its width can still be applied, but a height-only rule cannot be resolved. For example, `[media size=480 landscape=640 portrait=x640]` provides a width fallback. Dimensions must be integers between 1 and 10,000; do not add px or percent units. Options are space-separated and use no spaces around `=`. Invalid or duplicate options are rejected.

Existing `[images]`, `[videos]` and kind-specific overrides remain supported for custom templates. Use `[media]` with common options above to share sizes. To explicitly override them by media type:

```markdown
[media image_landscape=640 image_portrait=x640 video_landscape=800 video_portrait=x600]
```

The combined placeholder also accepts common options such as `size=480`, plus `image_size`, `video_size`, `image_square` and `video_square`. Kind-specific orientation rules override common orientation rules, which override generic size fallbacks. Options apply only to that placeholder, so `[images size=200]` elsewhere can use a different size. Legacy `{{images landscape=640 portrait=x640}}` notation also works.

Local files remain ordinary Obsidian embeds with a width suffix, for example `![[X Posts/attachments/post_123_image_1.jpg|640]]`. Keep X Clipper enabled for the video-width correction in Reading view and Live Preview, including popout windows. Remote images can be sized; remote videos and failed-download URLs remain links. Skip/omit rules and download settings are unchanged, and plain `[media]` retains its previous behavior. Changes apply to newly generated notes; existing notes are not rewritten.

The editor uses one preview note with generic landscape and portrait cards. They show requested widths and known aspect ratios without loading media; the Markdown source view shows the generated embeds. The variable help contains copyable shared-sizing examples.

## Development

Use `npm ci`, `npm test`, `npm run lint`, and `npm run build`. Tests require Node 18 or newer and run in memory with Obsidian API stand-ins. They do not access X, write notes, or change user settings. Production adds no new runtime dependencies. Lint is read-only; use `npm run lint:fix` explicitly for fixes. Build writes main.js and an unpacked Release directory; release.mjs does not create a ZIP.

Automated coverage includes both API formats, template validation and YAML types, all download/skip combinations, note preservation, rollback, settings loading, clipboard failures and tag UI state. Native Obsidian behavior, the minimum supported app version, mobile memory limits and remote rendering still require device testing.

API references: [FxTwitter](https://github.com/FxEmbed/FxEmbed/wiki/Status-Fetch-API), [vxTwitter](https://github.com/dylanpdx/BetterTwitFix/blob/main/api.md).
