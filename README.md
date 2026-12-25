# X Clipper

Save X (Twitter) posts as Obsidian notes, with optional local images and videos.

[日本語](README.ja.md)

## Changes from the original project

A fork of [RyotaUnzai/x-clipper](https://github.com/RyotaUnzai/x-clipper), based on [version 1.2.0](https://github.com/RyotaUnzai/x-clipper/commit/c311a71), with [version 1.2.1](https://github.com/RyotaUnzai/x-clipper/commit/c4dd98c) merged in (Obsidian review fixes: files removed through Obsidian's deletion preference, settings in Obsidian's settings search, official lint rules). Compare this branch with that version to see every change.

- **Requires Obsidian 1.13.0 or later** (1.7.2 in the original 1.2.1): settings are only given as definitions (shown in Obsidian's settings search), with no legacy settings page; long videos are always downloaded in parts with `Vault.appendBinary`; notices with buttons use `Notice.messageEl`.
- **Lint:** `eslint.config.mjs` uses the official `eslint-plugin-obsidianmd` recommended rules, with no warnings allowed.

### The note

- The note contains only the post, laid out as on X. There is no title heading and no Author / Saved / Original lines.
- Everything technical goes into Properties, so you can sort and filter by it.

```text
┌──────────────────────────────────────────────┐
│ (avatar)  Alice                              │  ← author header
│           @alice                             │
│ Replying to @bob                             │
│                                              │
│ Post text, with clickable links and @names   │
│ [ image ]  [ video ]                         │
│ Poll results                                 │
│ ┌────────────────────────────────────────┐   │
│ │ (avatar) Carol  @carol      View post  │   │  ← quoted post
│ │ Quoted text, images, videos            │   │
│ └────────────────────────────────────────┘   │
│ Community note                               │
└──────────────────────────────────────────────┘
```

```yaml
tags: [tools]
type: post            # or article
author_handle: alice
author_url: https://x.com/i/user/12345   # permanent user ID, survives handle changes
post_url: https://x.com/alice/status/42
date_posted: 2026-01-01T12:00:00          # Date & time properties, local time
date_saved: 2026-01-02T09:30:00
translated_from: es     # translated posts only
translated_to: en
image_count: 2        # left out when 0
video_count: 1        # left out when 0
thread_count: 3       # threads only
quoted_post_url: https://x.com/carol/status/40
reply_to: https://x.com/bob/status/41
cover: "[[Saved/X/attachments/post_42_image_1.jpg]]"
```

- **Cover:** the `cover` property is the article cover, else the first image, else a video's thumbnail, else the preview image of the link the post shares, else the quoted post's cover. Use it as the image of a Bases card view.
- **Link preview cover:** the preview image comes from X's link card, or, when X gives none, from the linked page's Open Graph tags (`og:image`, else `twitter:image`). The page is read only when the cover would use it. Turn off **Link previews as covers** to never read linked pages.
- **Callouts:** the author header and quote card are `x-clipper-author` and `x-clipper-quote` callouts (`x-author` and `x-quote` before), so they never clash with other plugins or CSS snippets. Notes saved before keep the old names and lose the styling until updated (for example by clipping them again with **Update**).
- **Dates:** saved and posted dates use a [Moment.js format](https://momentjs.com/docs/#/displaying/format/) of your choice, default `YYYY-MM-DD HH:mm`.
- **Note title:** the default note title is the post text, shortened to 80 characters, with line breaks turned into spaces.
- **Folder:** the default folder is `Saved/X` (an `X` folder inside a `Saved` folder). Any vault-relative path with subfolders works; missing folders are created when saving. The setting suggests the vault's folders as you type.
- **Tags:** tags from hashtags are optional and off by default.

### Content and media

- Images are saved at original resolution and videos at the highest-bitrate MP4. Videos are downloaded in 8 MB parts, so even long 4K videos save on phones without running out of memory (Obsidian 1.12.3 or later).
- Clipping closes the clip dialog and opens a progress dialog for the whole clip, from fetching to the last download. **Continue in background** (or closing it) moves the progress to a notice that stays until the clip ends. **Cancel download** stops a long video download; the video is linked instead. Links that failed open the clip dialog again, with your tags and choices.
- A clip started from an `obsidian://` link shows each long video download in a notice.

  ```text
  ┌ Clipping 3 posts ─────────────────────────────┐
  │ Saving post 2 of 3: downloading video 1 of    │
  │ @username...                                  │
  │ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░             │
  │ 23.5 of 57.0 MB · 41%                         │
  │     [Cancel download] [Continue in background] │
  └───────────────────────────────────────────────┘
  ```

- Polls are saved with their results.
- Links and @mentions stay clickable.
- More post data is available: posted time, engagement counts, language, community note, author bio, followers and profile picture.
- t.co links that remain are expanded only with your approval.
- **X Articles** are saved in full as Markdown: cover and headline first, images in place, `type: article`. `x.com/<user>/article/…` links work too.

### Quoted posts

- A quoted post gets its own note in `quoted/` (media in `quoted/attachments/`) and is embedded in the clip as a card.
- If the quoted post was already clipped, the clip's note is embedded instead.
- Clipping a post that was only quoted upgrades it: links move to the full clip and the quoted copy goes to the trash.

```text
Saved/
└── X/
    ├── My take.md          ← embeds ![[Saved/X/quoted/The original]]
    ├── attachments/
    └── quoted/
        ├── The original.md
        └── attachments/
```

### Threads

- **Clip whole thread** (on by default) saves the author's whole thread in one note, from any of its posts.
- The author header appears once, and a centered dot separates the posts.
- Quotes in the replies get their own notes too.

```text
(avatar)  Alice  @alice
First post of the thread
[ image ]
                ·
Second post
                ·
Third post
┌────────────────────────────────┐
│ (avatar) Carol  @carol         │
│ Quoted post, in its own note   │
└────────────────────────────────┘
```

### Translations

- **X's translation** of a post in another language, with setting **Translate posts** (on by default). It is X's own translation (Grok), fetched through FxTwitter. A post already in the translation language, or without one, is saved as before.
- **One tab menu** at the top of the note, above the author: the translation ("Translated from Spanish") and the original. It switches every post of the note at once (a whole thread). The tab titles can be edited in the template editor.
- **No extra space:** the two languages are plain note text, not a quote block. Each follows a title line, and an end marker (an HTML comment) closes them. In reading view and live preview, the plugin hides the titles, the marker and the language not shown, so the text sits where plain post text would. Source mode shows everything.
- **Properties:** `translated_from` and `translated_to`, under `date_saved` (language codes, e.g. `es` and `en`). When X's translation cannot be fetched, the note's `errors` property says so.
- **The note is named after the language shown first** (the translation or the original, as chosen when clipping).
- **Translation language:** Obsidian's language by default, or one chosen in the settings.
- **Which tab first:** **Translation first** in the clip dialog (shown when translations are on), with its default in the settings.
- **Threads and quoted posts' notes** are translated too. **Update saved posts** adds translations to saved posts.
- **Templates:** `[post_text]` shows both languages, and the menu is added at the top of the note when there are some; `[translated_text]` is the translation alone, `[translation_lang]` its language and `[translation_source_lang]` the original's. In YAML, `[post_text]` stays the original.
- **Without the plugin** (another app, a published vault), the menu is a list of the two titles, and both languages show one after the other, each under its title.

```text
 Translated from Spanish   Original
 ━━━━━━━━━━━━━━━━━━━━━━━
(avatar)  Alice  @alice
Greetings from the future.
                ·
Second post of the thread, translated too.
```

### Clip dialog

```text
┌ Clip post ─────────────────────────────┐
│ Post URLs                              │
│ ┌────────────────────────────┐ [Paste] │
│ │ https://x.com/a/status/1   │         │
│ │ https://x.com/b/status/2   │         │
│ └────────────────────────────┘         │
│ Tags            [                    ] │
│ #recent  #tags                         │
│ › Options                              │
│   Clip whole thread, Translation       │
│   first, Open after saving             │
│            [ Close ]  [ Clip 2 posts ] │
└────────────────────────────────────────┘
```

- **Options** (closed): **Clip whole thread**, **Translation first** (with translations on) and **Open after saving**, in a collapsible section like the update dialog's. Its summary lists the options that are on.
- **Several links at once,** one per line. All posts are fetched first, then one t.co question and one "already saved" question cover the whole batch, and one notice sums up the result.
- **Already saved posts are found at once:** before fetching anything, the links are matched against the saved notes, so the "already saved" question comes right away. If you keep the existing notes, nothing is fetched for them. A link that only turns out to be saved once fetched (e.g. a later post of a saved thread) is still asked about after fetching.
- **Links without `https://` or `www.`:** `x.com/username/status/…`, `www.x.com/…`, `twitter.com/…` and `mobile.twitter.com/…` are accepted, in the dialog and in shared text.
- **Tags** start empty each time. Under the field: the tags you typed last, then the tags of the 5 latest notes in the posts folder (newest first, by `date_saved`, else by file creation), then your most used tags. Read from the notes, the suggestions come back after a settings reset.
- **Failed links** open the dialog again to retry, with the tags you chose.
- **Same tag field as the share dialog** (placeholder `#tag #here`, suggestions, recent tags, Enter). **Tag suggestions:** while you type in **Tags**, the vault's existing tags are suggested, most used first. Picking one completes the word being typed.
- **Tags under the field:** up to three lines of tag buttons, with no label above and no `#` (as many as fit): the tags you typed last, then those of your latest saved posts, then the most used in your clips, then the vault's tags, most used first. A button adds or removes its tag. The other tags are found by typing.
- **Already saved posts:** you choose **Update** or **Skip**. Update rewrites the note, overwrites its media in place and renames it. It keeps the note's tags and the links to it.
- **Shortcuts and autofill:** Ctrl/Cmd+Enter in the links, or Enter in **Tags** (as in the share dialog), clips. The link field grows with its content. Password managers are asked to ignore the fields.

### Update saved posts

- **Command "Retry failed downloads":** for every saved note whose `errors` property lists a failed download, fetches the post again and downloads only the missing files; the files the note has are kept. Same progress dialog, final notice and **Retry** button as an update. The notice of a clip with failed downloads points to it.
- **Removing a media from a post:** "Remove from post, don't download" is in the menu of a post's downloaded file (file explorer, or an embedded image where Obsidian shows its file menu), of a link to a media on X (a download that failed or was skipped), and of the editor line that shows either. The command "Remove media from this post" lists the media of the open note and of the quoted posts' notes it embeds, each with a **Remove** button, which also works on mobile. The menus and the command only appear for notes in the posts folder (and its `quoted` folder) and for files in their `attachments` folders, never elsewhere in the vault. In every saved post's note that shows it, the media's embed or link is replaced by a mark such as *Image 2 (excluded from downloads)*, and so it stays after updates. The mark is a link that opens the image or video on X. For a file that was downloaded, its address is found by fetching the post again; if that fails, the mark is plain text until the next update adds the link. A mark is not offered for removal again. The media is also removed from the properties that name it (e.g. `cover`, `image_paths`, `image_urls`), and its file is trashed. Notes outside the posts folder are not changed, so an embed of it there is left broken. Each of these notes gets an `excluded_media` property, added whatever the template, listing what was removed: a downloaded file by its attachment's name (`post_<id>_image_2`), a media never downloaded by the ID X gives it in its URL. Clipping the post again, updating it or retrying its downloads never downloads these media: they get the same mark, don't count in `image_count`, `video_count` or `image_urls`, aren't used as the cover, and a failed download that was removed is no longer an error. The mark's note is the new "Excluded media note" label. A full media URL can be written in the list too. To get a media back, delete its entry and update the post.
- **Command "Update saved posts":** fetches saved posts again and rewrites their notes with the current template and settings, like **Update** in the clip dialog. Notes keep their tags and the links to them; your edits are lost. A post that cannot be fetched leaves its note unchanged and is listed in the final notice.
- **Quoted posts are updated too:** updating a post, from **Update saved posts** or by choosing **Update** in the clip dialog, also rewrites the notes of the posts it quotes (in `quoted`), so their text, media and excluded-media marks are current. Each quoted note is updated once per update, even if several posts quote it. If the quoted post can't be fetched, its note stays as it was and the post's `errors` says "Quoted post not updated: …". A quoted post that you clipped yourself is updated as its own clip.
- **Dialog:** in the same style as **Clip post**: collapsible sections whose headers are setting rows (chevron and title, a one-line summary under it), Obsidian's own fields and toggles, then **Cancel** and **Update** side by side at the end. **Update** is the main (accent) button, shows the count ("Update 12 notes") and is disabled when nothing matches.
- **Caution** (closed, "Slow, many requests"): what is rewritten, what is kept (tags, links to the note) and lost (your edits), and that many notes take long and make many requests. You can stop at any time.
- **Filters** (open): **Add a filter**, on the right of the section's header, shown while the section is open, opens a menu and adds a filter in its own box, with a remove button. No filter updates all posts; a note must match every line, and an empty line does not filter. Filter fields keep what you type as is (no automatic capitals, corrections or spell check).
  - **Saved date** / **Posted date:** **From** and/or **Until** a date and time. Saved uses `date_saved`, else the file's creation time; posted uses `date_posted`. A note without the date is left out.
  - **Tags:** any of these tags, nested tags included, with tag suggestions.
  - **Author:** posts by any of these @handles (`author_handle`, else the handle in `post_url`), with the saved posts' authors suggested.
  - **Property:** notes with a property; a value field appears to match notes whose property contains it (e.g. `author_handle` containing `alice`). Both fields suggest from the saved notes, most frequent first: property names, then that property's values (list items one by one).
  - **Quoted posts' notes:** left out or only these (offered when there are some, once).
  - **Unavailable posts:** notes marked `post_unavailable` (their post is gone from X), left out or only these. Added and set to **Left out** when the dialog opens if there are such notes; change it or remove it to include them.
  - **Pending posts:** a shortcut for a **Property** filter on `pending` (offered when some notes are pending), to finish the clips that did not end.
  - **Posts with errors:** a shortcut for a **Property** filter on `errors` (offered when some notes have errors, once).
- **Media** (closed): **Download images again**, **Download videos again** and **Download covers again** (video thumbnails and link previews), each on by default and shown only when the settings download them. Off, a note keeps the files it already has (media it never had stays a link, per the media settings), and linked pages are not read for covers.
- **Matching notes** (open, last): "12 notes / 140", then the list, updated as you type, each with its author and saved date. Quoted posts' notes come last, in a closed **Quoted posts' notes** group with their count. The list scrolls and shows the first 100 of each.
- **Quoted posts' notes** are rewritten in place and stay in the `quoted` folder: an update never turns one into a full clip. That only happens when the same post is clipped, or when its clipped note is updated while both exist.
- **Speed:** while a note is saved, the next notes' posts (with their threads and quoted posts) are already fetched from X, 3 at a time and up to 6 notes ahead, so most of the waiting overlaps. Each post is fetched once. Media downloads and note writes stay one after the other.
- **Progress:** one note after the other, quoted posts' notes first (so the notes quoting them get their new covers), in a progress dialog with **Stop** (after the current note) and **Continue in background**.
- **When posts fail:** the note gets the failure in its `errors` property, and the final notice groups the failures by reason, in plain words (e.g. "Post not found on X" for a deleted post), and has a **Retry** button that updates just those notes again, with the same media choices. With no connection, the reason says so instead of the phone's raw error. FxTwitter's error is reported, not that of vxTwitter (the fallback). A rate-limited request (HTTP 429) waits 15 seconds before its second try, instead of 2.

  ```text
  ┌ Update saved posts ───────────────────────────┐
  │ › Caution            Slow, many requests      │
  │ ⌄ Filters                     [+ Add a filter]│
  │   ┌ Saved date                            ✕ ┐ │
  │   │ From  [                ]                │ │
  │   │ Until [2026-01-31 23:59]                │ │
  │   └─────────────────────────────────────────┘ │
  │   ┌ Author                                ✕ ┐ │
  │   │ [@alice                               ] │ │
  │   └─────────────────────────────────────────┘ │
  │ › Media              Keeps the existing videos│
  │ ⌄ Matching notes     12 notes / 140           │
  │   Some post title    @alice · saved Jan 2     │
  │   Another post       @alice · saved Jan 9     │
  │   › Quoted posts' notes          2 notes      │
  │                  [Cancel] [Update 12 notes]   │
  └───────────────────────────────────────────────┘
  ```

### Templates

- **Syntax:** templates use `[variable]` and `[if variable]…[/if]`, and `[name:80]` shortens a value.
- **Variables:** an **Available variables** list documents every variable, and selecting one inserts it.
- **Properties X Clipper reads back:** under the YAML template, the editor recommends keeping `post_url`, `tags` and `date_saved` (essential: finding and updating notes, keeping tags, recent tags, update filters) and `date_posted`, `thread_count` and `cover` (refinements). Missing ones are listed with what they are used for, and saving without an essential one shows a notice.
- **Labels:** the line labels ("Author", "Saved", …) can be edited, with a live preview.
- **Display variables:** `[author_header]`, `[quote_block]`, `[thread]`, `[article_cover]` and `[cover]` give the X-style pieces of the default note.

### Other

- **Faster with large vaults:** a clip, a batch, an update or the finishing of pending notes now lists the posts folder once and then looks notes up in an index, instead of going through the whole vault each time it checks whether a post (or its quoted post) is already saved. The index lives only while that work runs; notes the plugin creates meanwhile are added to it. Opening **Update saved posts** no longer reads every saved note to tell threads apart: only the notes chosen for the update are read. On a test vault of 4,000 saved posts and 6,000 other notes, a batch of 20 clips went from 80 vault listings to 4 (426 to 49 ms), an update of 200 posts from 602 listings and 4,200 file reads to 6 listings and 400 reads (588 to 124 ms), and opening the update dialog from 4,000 file reads to none. `npm run bench` runs these measurements.
- **Clip from other apps** with a link, for example from share sheets or Shortcuts:

  ```text
  obsidian://x-clipper?url=https://x.com/alice/status/42&tags=tools&open=true&thread=true
  ```

- A shared post first asks for tags in a small dialog: an empty **Tags** field with your recent tags under it, **Cancel** (save nothing, like closing it) and **Confirm** (with the field empty, the post is saved without tags). On phones, the dialog moves up when the keyboard opens, so **Confirm** stays in view. Setting **Ask for tags when sharing**, on by default; turn it off to save shared posts right away.

  ```text
  ┌ Add tags ─────────────────────────────┐
  │ Tags   [                            ] │
  │ (reading) (tools) (art) (design) (ai) │
  │ (books) (video) (code) (news) (web)   │
  │ (ideas) (later) (fun) (science)       │
  │                   [Cancel] [Confirm]  │
  └───────────────────────────────────────┘
  ```

- **Settings:** grouped under Media, Tags, Quotes and links, and Templates.
- **No migrations:** settings are never changed automatically.
- **Fixes:** the template editor panes no longer overlap on phones.
- X Articles and the `obsidian://` link are ported from [lucassynnott/x-clipper](https://github.com/lucassynnott/x-clipper).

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

Open `obsidian://x-clipper?url=<encoded post URL>` to clip a post from another app, for example from an Android share-sheet automation (Tasker, MacroDroid, HTTP Shortcuts) or an iOS Shortcut. With **Ask for tags when sharing** on (the default), a small dialog first asks for tags (Skip saves without tags; Cancel or closing it saves nothing); the link's `tags` are added to the ones you type. Turn the setting off to save the post right away. Optional parameters:

| Parameter | Meaning |
|---|---|
| `url` | The post URL (URL-encoded). |
| `text` | Shared text containing a post URL; used when `url` is missing or invalid. |
| `tags` | Space- or comma-separated tags, e.g. `tags=reading%20tools`. |
| `open` | `true` or `false` to override **Open saved note after saving**. |
| `thread` | `true` or `false` to override **Clip whole threads**. |

Example: `obsidian://x-clipper?url=https%3A%2F%2Fx.com%2Fuser%2Fstatus%2F123&tags=inbox`

**Switching apps right after sharing (mobile):** leaving Obsidian cuts its connections, so a download in progress can fail. X Clipper doesn't wait for you to come back: the note is saved right away, and a file that failed meanwhile is listed in its `errors` property as "interrupted while Obsidian was in the background" (not "no connection").

**Pending notes:** a clip creates its note right away, in the posts folder, named "Pending post (ID)" with only its link, its tags and `pending: true`, plus `pending_options` with the clip's choices that differ from the settings, in words: `whole thread` or `single post`, `translation first` or `original first` (the latter only with translations on). Finishing the note later makes the same choices; without `pending_options`, it follows the settings. The note is filled in as the clip goes: the post's text first, still pending, then the media, and finally the full note, renamed, without `pending` and `pending_options`. So the clips in progress show in the vault, and a clip that never ended (Obsidian closed by you or by the phone, a crash) leaves a visible trace. A note stays pending when a passing problem stopped the clip or some of its media (no connection, Obsidian in the background, too many requests, X's service down), with the reason in its `errors` property ("Saving on … failed: …" when the post could not be fetched). Pending notes are finished quietly when Obsidian starts and when it comes back to the foreground: the post is fetched again and the note gets only the media it lacks, its tags kept. Nothing is opened; a notice says how many were finished. Each note is tried at most 3 times until Obsidian restarts. A new clip that fails for good (the post is gone from X) removes its pending note; a pending note whose post is gone is marked `post_unavailable` and is no longer pending. Update saved posts can also finish them, with its **Pending posts** filter. A clip that went on while Obsidian was in the background doesn't open its note when it ends, even with "Open note after saving" on: you stay where you are, and a notice "Saved “…”" offers an **Open** button.

## Installation

Requires Obsidian **1.13.0 or later**. The plugin's settings appear in Obsidian's settings search.

Install X Clipper from Community plugins, or copy main.js, manifest.json and styles.css from a release into `.obsidian/plugins/x-clipper/` and enable it. After replacing a running plugin, disable and re-enable it or restart Obsidian.

## Settings

After the folder and after-save options, settings are grouped under **Media**, **Tags**, **Translations**, **Quotes and links** and **Templates**, in the order below.

| Setting | Default | Behavior |
|---|---|---|
| Posts folder | Saved/X | Vault-relative folder, subfolders separated by `/`; missing folders are created. Empty means the vault root. Suggests existing folders as you type. Saved when the field loses focus or a suggestion is picked. |
| Copy note link to clipboard | On | Copies a link including the vault-relative path. Failure does not fail the saved note. |
| Open saved note after saving | On | Also configurable for each clip. |
| Clip whole threads | On | Default for the dialog's **Clip whole thread** toggle: save the author's whole thread in one note. |
| Ask for tags when sharing | On | A post from an `obsidian://x-clipper` link first asks for tags in a small dialog. Off: it is saved right away. |
| Download images | On | Saves images under `{Posts folder}/attachments/`. |
| Download videos | On | Independently controls videos. |
| Link previews as covers | On | A post that shares a link and has no image or video gets the link's preview image as its `cover`. When X's card has no image, the linked page is read for it. Off: no link preview cover, and linked pages are never contacted. |
| Media when downloading is disabled | Keep URL links | Choose links, omit, or remote images / video links. |
| Tags from hashtags | Off | Add the post's hashtags to the note's `tags`. When off, hashtags stay in the text only; tags typed when clipping are always added. |
| Translate posts | On | Save X's translation of a post in another language, in a tab next to the original; the note is named after the language shown first. |
| Translation language | Obsidian's language | The language posts are translated into. |
| Translation first | On | Default for the clip dialog's **Translation first** toggle: the translation's tab comes first, else the original's. |
| Save quoted posts as notes | On | Save a quoted post as its own note in `{Posts folder}/quoted/` and embed it. When off, the quote is a card inside the note. |
| Saved date format | YYYY-MM-DD HH:mm | [Moment.js format](https://momentjs.com/docs/#/displaying/format/) for `[saved_display]` and the Saved line, e.g. `MMMM D, YYYY h:mm A`. Month and weekday names follow Obsidian's display language. |
| Expand remaining t.co links | Ask each time | Links are already saved as full URLs. When a few stay shortened as t.co links (for example at the end of long posts fetched from the backup source), ask each time, always look up their full URLs, or keep them. |
| Note template | Default | Open the dedicated two-pane editor to customize new notes with live preview. |

Disabling downloads prevents media requests, attachment writes and attachment-directory creation for that media type. The post-data API is still requested. Remote images load when the note is viewed and can use network traffic, memory and application caches. Videos in remote mode remain ordinary links. Remote URLs may stop working; they are not an offline archive. Linked media is requested only when followed. Existing downloaded files are not deleted when the setting changes. If your plugin settings sync between devices, these settings can apply to those devices too.

Downloaded media is fetched sequentially at the best available quality: images at original resolution and videos at the highest-bitrate MP4. Only HTTPS media on twimg.com hosts is accepted, and content types are validated. Failed media does not stop text-note saving; safe source URLs are retained as links labeled download failed. Only successfully saved files get local embeds. If note creation fails, newly created attachments and empty folders are cleaned up where safe using Obsidian's configured deletion preference; existing files are not removed. Cleanup failures are reported without falling back to permanent deletion.

## Templates

The default note contains only the post, laid out like on X: **article cover and headline (X Articles) → profile picture, name and @handle → Replying to → text → images / videos → poll → quoted post (embedded from its own note) → community note**. There is no title heading (the file name is the title) and no Author / Saved / Original link lines. Empty sections are omitted. Everything technical is stored as Properties (frontmatter) so you can sort, filter and search by it:

| Property | Content |
|---|---|
| tags | Tags as a list |
| type | `article` for X Articles, otherwise `post` |
| author_handle, author_url | Handle and profile link. The link uses the permanent user ID (`x.com/i/user/…`), so it keeps working after a handle change; without an ID (vxTwitter fallback) it uses the handle. |
| post_url | Link to the post (also used to recognize already-saved posts) |
| date_posted, date_saved | Date & time properties (local time) |
| translated_from, translated_to | Language codes of the original post and of X's translation, for a translated post |
| post_unavailable | `true` when **Update saved posts** found the post gone from X (deleted, or from a private or suspended account). Such notes are left out of the next updates by default. Removed when an update succeeds again. |
| errors | What went wrong, when something did: one short line each, in plain words (see below). Added automatically, whatever the frontmatter template. |
| image_count, video_count | Number of images and videos (of the whole thread for a thread); left out when there are none |
| thread_count | Number of posts, for a thread |
| quoted_post_url | Link to the quoted post |
| reply_to | Link to the replied-to post |
| cover | Cover image: the X Article cover, else the post's first image, else its first video's thumbnail, else the preview image of the link it shares (with **Link previews as covers**), else the quoted post's cover (its image or video thumbnail). A link to the downloaded file, or the image URL when images are not downloaded (none with **Omit**). A video thumbnail or link preview image is downloaded (as `…_thumb.jpg` or `…_preview.jpg`, not shown in the note) only when it is the cover and images are downloaded. The preview image is X's link card image, else the linked page's `og:image` or `twitter:image` (an HTTPS image on a public host; the page has 15 seconds to answer, and an `http://` link is read over HTTPS first). Use it as the image property of a Bases card view. |

**Errors property:** a note gets an `errors` list whenever something went wrong while making it, whatever the frontmatter template, so problem notes are easy to find (and to fix with **Update saved posts**, which has a **Posts with errors** filter). Each line says what and why, in plain words:

```yaml
errors:
  - "Image 2 not downloaded: no longer on X"
  - "Post 3, video 1 not downloaded: no connection"
  - "Cover image not downloaded: X refused access"
  - "Translation unavailable: X's translation service did not answer"
  - "Thread not loaded, only this post saved: too many requests, try again later"
  - "Quoted post not loaded, kept inside the note: post is private or protected"
  - "Update on 2026-12-06 failed: post not found on X (deleted, private or wrong link)"
```

The property disappears when the note is saved again without problems. A failed update only adds its line (replacing an earlier update's) and leaves the rest of the note unchanged. When the post itself is gone from X, the note also gets `post_unavailable: true`, so the next updates leave it out by default.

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
| Excluded media note | excluded from downloads | Shown in parentheses in the mark that replaces a media removed from the post |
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
| author_header, author_avatar | Profile picture, name and @handle laid out like on X (an `x-clipper-author` callout styled by the plugin), or just the picture. The picture is shown from X, not downloaded. |
| quote_block, community_note_block | Quoted post: an embed of its own note, or (when that note is off or unavailable, and in the editor preview) an X-style card (`[!x-clipper-quote]` callout: a View post link on top, the quoted author's picture, name and @handle as a nested `[!x-clipper-author]` callout, then its text, images and videos); community note as a `[!note]` callout. |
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

Local files remain ordinary Obsidian embeds with a width suffix, for example `![[Saved/X/attachments/post_123_image_1.jpg|640]]`. Keep X Clipper enabled for the video-width correction in Reading view and Live Preview, including popout windows. Remote images can be sized; remote videos and failed-download URLs remain links. Skip/omit rules and download settings are unchanged, and plain `[media]` retains its previous behavior. Changes apply to newly generated notes; existing notes are not rewritten.

The editor uses one preview note with generic landscape and portrait cards. They show requested widths and known aspect ratios without loading media; the Markdown source view shows the generated embeds. The variable help contains copyable shared-sizing examples.

## Development

Development requires Node.js 20.19+, 22.13+, or 24+. Use `npm ci`, `npm test`, `npm run lint`, and `npm run build`; `npm run bench` measures the plugin's local work on a large in-memory vault (set its size with `SAVED`, `OTHER`, `UPDATE` and `RUNS`). Tests run in memory with Obsidian API stand-ins. They do not access X, write notes, or change user settings. Production adds no new runtime dependencies. Lint runs the official `eslint-plugin-obsidianmd` recommended rules with type information and fails on warnings as well as errors. It is read-only; use `npm run lint:fix` explicitly for fixes. Build writes main.js and an unpacked Release directory; release.mjs does not create a ZIP.

Automated coverage includes both API formats, template validation and YAML types, all download/skip combinations, note preservation, rollback through FileManager, settings loading, clipboard failures and tag UI state. Compatibility tests also cover settings-search indexing without side effects, retained editor leaves, window-timer cleanup, Unicode tags and control characters. Native Obsidian behavior, the minimum supported app version, mobile memory limits and remote rendering still require device testing.

API references: [FxTwitter](https://github.com/FxEmbed/FxEmbed/wiki/Status-Fetch-API), [vxTwitter](https://github.com/dylanpdx/BetterTwitFix/blob/main/api.md).
