# How to check what Collet sends

Collet's tools run in your browser. This page says exactly what that means and how to check it yourself, without trusting this page.

## What the page is allowed to do

Every page is served with a Content-Security-Policy header. The parts that matter for your data:

- `connect-src 'self'`: the page and its workers can fetch only from `collet.ashwinsathian.com`. Fetches, XHR, beacons and WebSockets to any other site are blocked by the browser.
- `img-src 'self' data: blob:`, `font-src 'self'`, `script-src 'self'`: images, fonts and scripts load only from this site. There are no analytics, ads, CDNs or font services.
- `form-action 'none'`: no form on the page can submit anywhere.
- `require-trusted-types-for 'script'`: script cannot turn a string into HTML or into a script URL except through one policy that accepts only this site's own files.

What the policy does not cover: it does not stop script on the page from navigating the tab to another address. Collet's code navigates only when you follow a link, and every library that reads your input (jq, SQLite, Prettier, the parsers and crypto libraries) runs in a worker, which cannot navigate.

## What the server does

The site is a set of static files on Cloudflare. There is no server code: nothing receives what you type, because nothing is listening. The source is at [github.com/AshwinSathian/collet](https://github.com/AshwinSathian/collet).

## What is stored in your browser

- For the current tab only (`sessionStorage`): your current input on each tool, so a reload does not lose it, and a value you send from one tool to the next. Values over 1 MB, and files, are stored encrypted in IndexedDB with the key in `sessionStorage`, and deleted when the next tool reads them. Duplicating a tab copies this storage, and a browser that restores your last session may bring it back.
- Kept between visits (`localStorage`): option choices such as indent width, pane widths, pinned and recent tools, and your theme. Never input, output, keys or passwords.
- The service worker caches Collet's own files so tools work offline.

**Clear everything Collet stored in this browser** in the palette (Ctrl K or ⌘ K) deletes all of it except the cached site files, which hold nothing you typed.

## Share links

A share link holds the tool and its settings in the part of the address after `#`, which browsers do not send to the server. Keys and passwords are never put in a link. Your input goes in only if you tick **Include the input**, and if Collet finds something that looks like a credential it offers to replace it with `[REDACTED]`. The link is still kept in your browser history, in browsers that sync history, and in any chat or ticket you paste it into.

## Check it yourself

1. Open the browser's developer tools (F12, or ⌥⌘I on a Mac) and choose the **Network** panel.
2. Reload the page, then use a tool with something you can recognise, such as `canary-12345`.
3. Every request in the list is to `collet.ashwinsathian.com` and is a GET for a file. Search the panel for `canary-12345`: it appears in no request.
4. In the **Console**, run `fetch("https://example.com")`. The browser refuses it and names the policy.
5. The **Local** button at the top of every page lists the requests the page has made, from the browser's own Resource Timing record, and shows the policy header. It cannot list requests made inside workers; the Network panel shows those.
